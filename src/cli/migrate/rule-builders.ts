/** Rule shape and builders. `target` separates a main.ts API from a bridge command. */

import type { Confidence, Context, Role, TargetKind, Verdict } from "./project.ts";

export type Reason = string | ((ctx: Context) => string);

export interface Rule {
	electron: string;
	pattern: RegExp;
	verdict: Verdict;
	reason: Reason;
	confidence: Confidence;
	crust?: string;
	target?: TargetKind;
	roles?: Role[];
}

export const effectReason = (c: Context): string =>
	`Effect RpcServer: ${c.effectChannels} channels not enumerable`;
export const trpcReason = (c: Context): string =>
	`electron-trpc: ${c.trpcProcedures} procedures not enumerable`;
export const comlinkReason = (c: Context): string =>
	`comlink: ${c.comlinkEndpoints} endpoints not enumerable`;
export const dynamicReason = (c: Context): string =>
	`Channel is not a literal; ${c.effectChannels} Rpc.make channels and ` +
	`${c.trpcProcedures} trpc procedures not enumerated`;

/** A crust main-process API: no per-OS support question, the report prints main.ts. */
export const b = (electron: string, pattern: RegExp, reason: string, crust: string): Rule => ({
	electron,
	pattern,
	verdict: "map",
	reason,
	confidence: "high",
	target: "backend",
	crust,
});

/** A bridge command: the only target `supports()` may be asked about. */
export const c = (
	electron: string,
	pattern: RegExp,
	reason: string,
	crust: string,
	confidence: Confidence = "high",
): Rule => ({ electron, pattern, verdict: "map", reason, confidence, target: "command", crust });

/** A config field, not a backend API and not a bridge command. */
export const f = (electron: string, pattern: RegExp, reason: string, crust: string): Rule => ({
	electron,
	pattern,
	verdict: "map",
	reason,
	confidence: "high",
	crust,
});

export const s = (
	electron: string,
	pattern: RegExp,
	reason: Reason,
	confidence: Confidence = "high",
	roles?: Role[],
): Rule => ({
	electron,
	pattern,
	verdict: "shim",
	reason,
	confidence,
	roles,
});

export const w = (
	electron: string,
	pattern: RegExp,
	reason: string,
	confidence: Confidence = "high",
	roles?: Role[],
): Rule => ({ electron, pattern, verdict: "rewrite", reason, confidence, roles });
