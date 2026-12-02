/**
 * The listener bookkeeping behind `crust:navigation`'s `start` and `stop`. A native delegate is
 * installed once per target and fans every callback out to all pages listening on that target.
 *
 * A second `start` must not call the adapter's `start` again: the platform keeps one listener per
 * webview and its "already installed" branch deletes the first page's entry, which silences events
 * for everyone. Here the second caller only registers another page and gets the first install's
 * answer. `stop` removes one page and uninstalls only when the last page leaves.
 *
 * The per-page key must not be `emit`: the bridge hands every handler the same process-wide emit,
 * so two pages collapsed into one entry and one page's `stop` silenced the other. `ctx.pageId` is
 * minted per document and forwarded by the runner; `emit` remains the fallback for direct callers.
 */
import type { PluginContext } from "./define";
import { failure } from "./navigation-target";
import type {
	NavigationAdapter,
	NavigationEventKind,
	NavigationEventPayload,
	NavigationFailure,
} from "./navigation-types";

type Identity = string | PluginContext["emit"];

type Installed = {
	pages: Map<Identity, PluginContext["emit"]>;
	status: number;
	reason: string;
	stops: (() => void)[];
	/** The webview instance for a real adapter; label fallback only when no instance exists. */
	instance?: string;
	/** The labels recorded for the close path only, never used as the live key. */
	label?: string;
	owner?: string;
};

export type StartAnswer = { ok: true; status: number; reason: string } | NavigationFailure;
export type StopAnswer = { ok: true; stopped: boolean } | NavigationFailure;

/** Every live bookkeeping instance, so a window close can invalidate one from the platform half. */
const active = new Set<NavigationListeners>();

/** Drop every install for one webview instance. Preferred on platforms that expose its pointer. */
export function invalidateNavigationInstance(instance: string | number): void {
	for (const listeners of active) listeners.invalidateInstance(String(instance));
}

/** Label fallback for a close path that has no webview pointer to name. */
export function invalidateNavigation(label?: string): void {
	for (const listeners of active) listeners.invalidate(label);
}

export class NavigationListeners {
	readonly #installs = new Map<string, Installed>();

	constructor() {
		active.add(this);
	}

	/**
	 * Identity is the webview instance, never the reusable label. Where an adapter has no instance,
	 * the credential-bound owner is the key — a page-supplied `label` is only a routing hint and
	 * must not decide whose listener a document installs.
	 */
	private key(label: string | undefined, web: NavigationAdapter, owner?: string): string {
		const instance = web.identity?.(label);
		return instance === undefined
			? `owner:${owner ?? label ?? ""}`
			: `instance:${String(instance)}`;
	}

	/** Forget one webview's installs by instance; used by the close path. */
	invalidateInstance(instance: string): void {
		for (const [key, install] of this.#installs) {
			if (install.instance !== instance) continue;
			this.#drop(key, install);
		}
	}

	/** Label fallback for a close path that cannot name the webview instance. */
	invalidate(label?: string): void {
		for (const [key, install] of this.#installs) {
			if (
				install.instance !== undefined ||
				(install.label !== label && install.owner !== label)
			)
				continue;
			this.#drop(key, install);
		}
	}

	#drop(key: string, install: Installed): void {
		for (const stop of install.stops) {
			try {
				stop();
			} catch {
				// A webview already gone needs no delegate removal.
			}
		}
		this.#installs.delete(key);
	}

	start(
		web: NavigationAdapter,
		label: string | undefined,
		emit: PluginContext["emit"],
		pageId?: string,
		owner?: string,
	): StartAnswer {
		const key = this.key(label, web, owner);
		const instance = web.identity?.(label);
		const identity: Identity = pageId ?? emit;
		const current = this.#installs.get(key);
		if (current) {
			// A new document in the SAME webview replaces the old one: two pages in one window are
			// one delegate, and the old document must not keep receiving this window's events.
			if (pageId !== undefined) current.pages.clear();
			current.pages.set(identity, emit);
			return { ok: true, status: current.status, reason: current.reason };
		}
		const pages = new Map<Identity, PluginContext["emit"]>([[identity, emit]]);
		const listener = (kind: NavigationEventKind, payload: NavigationEventPayload): void => {
			for (const send of pages.values()) {
				try {
					send(`navigation:${kind}`, payload);
				} catch {
					// A page handler that throws must not unwind into AppKit's delegate call.
				}
			}
		};
		const installed = web.start(listener, label);
		if (!installed.ok) {
			return {
				ok: false,
				code: "handler-error",
				message: installed.reason,
			};
		}
		this.#installs.set(key, {
			pages,
			status: installed.status,
			reason: installed.reason,
			stops: [() => web.stop(label)],
			...(instance === undefined ? {} : { instance: String(instance) }),
			label,
			owner,
		});
		return { ok: true, status: installed.status, reason: installed.reason };
	}

	stop(
		web: NavigationAdapter,
		label: string | undefined,
		emit: PluginContext["emit"],
		pageId?: string,
		owner?: string,
	): StopAnswer {
		const key = this.key(label, web, owner);
		const current = this.#installs.get(key);
		if (current) {
			current.pages.delete(pageId ?? emit);
			if (current.pages.size > 0) return { ok: true, stopped: false };
			this.#installs.delete(key);
		}
		try {
			web.stop(label);
			return { ok: true, stopped: true };
		} catch (error) {
			// An unknown label is the resolver's refusal, which the caller can fix; any other
			// throw still means the delegate is gone either way, which is what `stop` promised.
			const refused = failure(error);
			if (refused.code === "bad-request") return refused;
			return { ok: true, stopped: false };
		}
	}
}
