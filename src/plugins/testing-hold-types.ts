/**
 * The vocabulary of the app-facing hold pair, split from `testing-types.ts` so neither file passes
 * the 200-line cap. Re-exported there, so a caller keeps one import path for the whole namespace.
 */

import type { TestingFailure } from "./testing-types";

/** Hold's label has no default: it keys the long-lived holder and the later release. */
export interface TestingHoldArgs {
	label: string;
	ttlMs?: number;
}
export interface TestingReleaseArgs {
	label: string;
}
export interface HoldResult {
	readonly ok: true;
	readonly label: string;
	readonly ttlMs: number;
	/** Millisecond timestamp when the registry auto-releases this hold. */
	readonly expiresAt: number;
}
export interface ReleaseResult {
	readonly ok: true;
	readonly label: string;
	readonly released: true;
}
/** The pair every platform that supports a hold must implement. */
export interface HoldMethods {
	hold(label: string, ttlMs: number): Promise<HoldResult | TestingFailure>;
	release(label: string): Promise<ReleaseResult | TestingFailure>;
}
