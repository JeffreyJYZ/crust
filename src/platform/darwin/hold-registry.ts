/**
 * The app-facing occlusion hold: a label owns one holder on each of the two existing ref-counted
 * owners for its whole TTL. A capture racing it only raises the count and lowers it again, so the
 * last holder out is the one that restores WebKit's default. This module is a pure factory: its only
 * imports from `occlusion.ts` are types, so the hoisted re-export there cannot read an uninitialised
 * owner. The one process-wide instance is built in `occlusion.ts`, where the owners are declared.
 */
import type { OcclusionOwner, OcclusionSender } from "./occlusion.ts";

/** Contract defaults: the namespace's liveness budget, and a finite ceiling. */
export const HOLD_DEFAULT_TTL_MS = 30_000;
export const HOLD_MAX_TTL_MS = 600_000;

/** Named refusals, so a driver branches on a code instead of string-matching a stack. */
export const HOLD_PRODUCTION_UNAVAILABLE =
	"crust: testing.hold: harness-only occlusion hold is unavailable in a production bundle; no hold was started";
export const HOLD_OCCLUSION_UNAVAILABLE =
	"crust: testing.hold: unsupported WebKit _setWindowOcclusionDetectionEnabled: is absent on this macOS; no hold was started";
export const HOLD_PRIME_UNAVAILABLE =
	"crust: testing.hold prime-unavailable: the harness-only composited-bit override cannot be used here; no hold was started";

export const holdBadTtl = (value: unknown): string =>
	`crust: testing.hold: "ttlMs" must be an integer in 1..600000, got ${JSON.stringify(value)}`;
export const holdDuplicateLabel = (label: string): string =>
	`crust: testing.hold: a hold labelled ${JSON.stringify(label)} is already active; release it first or pick another label`;
export const holdNotFound = (label: string): string =>
	`crust: testing.release: no hold labelled ${JSON.stringify(label)}`;
export const holdExpired = (label: string): string =>
	`crust: testing.release: hold ${JSON.stringify(label)} has expired and was already released`;

/** The view and both private setters the adapter supplies, unwrapped. */
export interface HoldRequest {
	label: string;
	view: number;
	ttlMs: number;
	occlusion: OcclusionSender;
	/** NSWindow's setter: `true` sets the bit, so the registry inverts it as capture does. */
	prime: OcclusionSender;
}

export interface HoldFailure {
	ok: false;
	code:
		| "bad-request"
		| "duplicate-label"
		| "occlusion-unavailable"
		| "prime-unavailable"
		| "not-found";
	message: string;
}
export interface HoldRegistry {
	acquire(
		request: HoldRequest,
	): HoldFailure | { ok: true; label: string; ttlMs: number; expiresAt: number };
	release(label: string): HoldFailure | { ok: true; label: string; released: true };
	releaseAll(): void;
	/** Window close releases every hold on that webview, not just one keyed by window label. */
	releaseView(view: number): void;
	labels(): string[];
}

/** A test supplies both owners and a clock, so TTL and restore paths need no GUI. */
export interface HoldDeps {
	occlusion: OcclusionOwner;
	prime: OcclusionOwner;
	now?: () => number;
	setTimer?: (fn: () => void, ms: number) => unknown;
	clearTimer?: (timer: unknown) => void;
}

interface Hold {
	view: number;
	occlusionHolder: symbol;
	primeHolder: symbol;
	timer: unknown;
}

export function createHoldRegistry(deps: HoldDeps): HoldRegistry {
	const now = deps.now ?? Date.now;
	const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
	const clearTimer =
		deps.clearTimer ?? ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
	const active = new Map<string, Hold>();
	const expired = new Set<string>();

	/** Both owners keep their own count; only the last holder out sends a restore. */
	const drop = (label: string, markExpired: boolean): void => {
		const hold = active.get(label);
		if (hold === undefined) return;
		active.delete(label);
		clearTimer(hold.timer);
		deps.occlusion.release(hold.view, hold.occlusionHolder);
		deps.prime.release(hold.view, hold.primeHolder);
		if (markExpired) expired.add(label);
	};

	return {
		acquire(request) {
			const { label, ttlMs, view } = request;
			if (!Number.isInteger(ttlMs) || ttlMs < 1 || ttlMs > HOLD_MAX_TTL_MS) {
				return { ok: false, code: "bad-request", message: holdBadTtl(ttlMs) };
			}
			if (active.has(label))
				return { ok: false, code: "duplicate-label", message: holdDuplicateLabel(label) };
			expired.delete(label); // a released or expired label may be held again
			const occlusionHolder = Symbol(`testing.hold ${label} occlusion`);
			const primeHolder = Symbol(`testing.hold ${label} prime`);
			if (!deps.occlusion.acquire(view, occlusionHolder, request.occlusion)) {
				return {
					ok: false,
					code: "occlusion-unavailable",
					message: HOLD_OCCLUSION_UNAVAILABLE,
				};
			}
			const primeSend: OcclusionSender = (target, enabled) => request.prime(target, !enabled);
			if (!deps.prime.acquire(view, primeHolder, primeSend)) {
				deps.occlusion.release(view, occlusionHolder); // partial acquire rolled back
				return { ok: false, code: "prime-unavailable", message: HOLD_PRIME_UNAVAILABLE };
			}
			const expiresAt = now() + ttlMs;
			const timer = setTimer(() => drop(label, true), ttlMs);
			active.set(label, { view, occlusionHolder, primeHolder, timer });
			return { ok: true, label, ttlMs, expiresAt };
		},
		release(label) {
			if (!active.has(label)) {
				return {
					ok: false,
					code: "not-found",
					message: expired.has(label) ? holdExpired(label) : holdNotFound(label),
				};
			}
			drop(label, false);
			return { ok: true, label, released: true };
		},
		releaseAll() {
			for (const label of [...active.keys()]) drop(label, false);
		},
		releaseView(view) {
			for (const [label, hold] of [...active]) if (hold.view === view) drop(label, false);
		},
		labels() {
			return [...active.keys()];
		},
	};
}
