/**
 * The invoke handler table: seeded when the bridge starts, extensible afterwards.
 *
 * Why late registration exists: `startBridge` used to snapshot the handler map before the window
 * existed, so every plugin had to finish building ahead of the first document. A table that accepts
 * a handler later lets the runtime create the window, start the navigation and mount plugins while
 * WebKit is still fetching the page; an invoke that arrives inside that window waits for its
 * handler instead of answering `unknown-command`.
 *
 * Semantics, fixed here so a race has exactly one answer:
 *
 * - Registration is absent-only. `register` refuses a key that already has a handler with the same
 *   `bad-request` duplicate refusal `handlerMap` gives at start, so a late registration can never
 *   replace or hijack an existing command, and a waiter can only ever be resolved with the one
 *   handler its key will have.
 * - The wait is bounded by `waitMs`. On expiry `resolve` answers `undefined`, and the runner turns
 *   that into the same `unknown-command` refusal a missing command always produced, so expiry is
 *   never a different, quieter error.
 * - A waiter settles once. Registration hands every waiter for its key the stored handler, and a
 *   timer that fires afterwards is a no-op, so no handler is dispatched after its wait was refused,
 *   and none is refused after it was handed over.
 * - A late handler gains no authority. The capability table is compiled when the bridge starts, so
 *   a handler registered afterwards can only run what the app's config already allows.
 *
 * `waitMs` is 0 at the bridge unless asked for, so a bridge that never opts in behaves exactly as
 * before: one synchronous lookup, then the refusal.
 */

import type { CommandHandler } from "../../plugins/define";
import { CrustError } from "../errors";

type Waiter = (handler: CommandHandler | undefined) => void;

export class HandlerTable {
	private readonly handlers: Map<string, CommandHandler>;
	private readonly waiters = new Map<string, Set<Waiter>>();
	private readonly waitMs: number;
	/** Last chance for a key no map entry answers: a plugin built on the first call that names it. */
	private readonly lookup: ((key: string) => CommandHandler | undefined) | undefined;

	constructor(
		initial: Map<string, CommandHandler>,
		waitMs = 0,
		lookup?: (key: string) => CommandHandler | undefined,
	) {
		this.handlers = initial;
		this.waitMs = Number.isFinite(waitMs) && waitMs > 0 ? waitMs : 0;
		this.lookup = lookup;
	}

	get size(): number {
		return this.handlers.size;
	}

	has(key: string): boolean {
		return this.handlers.has(key) || this.lookup?.(key) !== undefined;
	}

	get(key: string): CommandHandler | undefined {
		return this.handlers.get(key) ?? this.lookup?.(key);
	}

	/**
	 * Register a handler after the bridge is built. Absent-only: an existing key is a refused
	 * duplicate, never a replacement, because a replacement could swap the handler under an
	 * invoke that already resolved it.
	 */
	register(key: string, handler: CommandHandler): this {
		if (!key.includes(".")) {
			throw new CrustError("bad-request", `handlers: "${key}" needs a "plugin.command" form`);
		}
		if (typeof handler !== "function") {
			throw new CrustError("bad-request", `handlers: ${key} is not a function`);
		}
		if (this.handlers.has(key)) {
			throw new CrustError("bad-request", `duplicate handler "${key}"`);
		}
		this.handlers.set(key, handler);
		const waiting = this.waiters.get(key);
		if (waiting === undefined) return this;
		this.waiters.delete(key);
		for (const waiter of waiting) waiter(handler);
		return this;
	}

	/** The handler now, or one registered within `waitMs`, or `undefined` when the wait expires. */
	async resolve(key: string): Promise<CommandHandler | undefined> {
		// The same `get` as every other lookup, so a deferred plugin is built here rather than held
		// out and answered `unknown-command` after the wait.
		const present = this.get(key);
		if (present !== undefined) return present;
		if (this.waitMs === 0) return undefined;
		return await new Promise<CommandHandler | undefined>((resolve) => {
			let settled = false;
			const waiting = this.waiters.get(key) ?? new Set<Waiter>();
			this.waiters.set(key, waiting);
			const settle = (handler: CommandHandler | undefined): void => {
				if (settled) return;
				settled = true;
				clearTimeout(timer);
				resolve(handler);
			};
			const timer = setTimeout(() => {
				waiting.delete(settle);
				if (waiting.size === 0) this.waiters.delete(key);
				settle(undefined);
			}, this.waitMs);
			// A pending wait must never keep the process alive on its own.
			timer.unref();
			waiting.add(settle);
		});
	}
}
