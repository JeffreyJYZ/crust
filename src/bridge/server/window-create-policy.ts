/**
 * The authority a page-initiated `window.create` is allowed. The bridge owns this policy: it is the
 * only place that knows the configured windows, the compiled grant table and the document-token
 * ledger. The window plugin receives a per-call view through its context, never the process seed.
 *
 * A page's `window:create` grant may open only a label the app declared as a window and whose grants
 * are a subset of the caller's. The child then gets a fresh non-seeding document token bound to that
 * label, so it holds exactly those grants and cannot mint another label's document.
 */

import type { SecurityConfig } from "../../config/types.ts";
import type { CompiledCapabilities } from "./capabilities.ts";
import { type DocumentTokenLedger, mintDocumentToken } from "./document-tokens.ts";

/** Why a requested label is not allowed. Both refusals happen before any token is minted. */
export type WindowCreateRefusal = "undeclared-window" | "unauthorized-label";

/** The per-call view handed to `window.create`. `authority` is bound to the bearer token, not the body. */
export interface WindowCreateAuthority {
	readonly authority: string | undefined;
	/** `undefined` when `label` may be created; otherwise the reason to refuse it. */
	refusal(label: string): WindowCreateRefusal | undefined;
	/** Issue a non-seeding document token bound to the authorised label. */
	mint(label: string): string;
}

/** The bridge-wide half: config-derived, compiled once per bridge. */
export interface WindowCreatePolicy {
	readonly declared: ReadonlySet<string>;
	grantsWithin(caller: string | undefined, target: string): boolean;
	mint(label: string): string;
}

export function createWindowCreatePolicy(
	windows: readonly { label: string }[] | undefined,
	security: Pick<SecurityConfig, "grants"> | undefined,
	capabilities: CompiledCapabilities,
	ledger: DocumentTokenLedger,
): WindowCreatePolicy {
	return {
		// A grants entry declares a label without opening a window at startup. `windows` alone is
		// not enough: those labels already exist, so a page create would be a duplicate, and a
		// dynamic child label needs a way to be declared.
		declared: new Set([
			...(windows ?? []).map((window) => window.label),
			...Object.keys(security?.grants ?? {}),
		]),
		grantsWithin(caller, target) {
			if (capabilities.open) return true;
			// Each target pattern stands for everything it matches. It fits inside the caller's grants
			// only when the caller's patterns already allow that pattern itself; a narrower caller is
			// refused rather than guessed to be enough.
			return capabilities
				.actionsFor(target)
				.every((action) => capabilities.allows(caller, action));
		},
		mint(label) {
			return mintDocumentToken(ledger, label);
		},
	};
}

/** Bind the policy to one call's authority. The body's `window` hint never reaches this function. */
export function windowCreateAuthority(
	policy: WindowCreatePolicy,
	authority: string | undefined,
): WindowCreateAuthority {
	return {
		authority,
		refusal(label) {
			if (!policy.declared.has(label)) return "undeclared-window";
			if (!policy.grantsWithin(authority, label)) return "unauthorized-label";
			return undefined;
		},
		mint: (label) => policy.mint(label),
	};
}
