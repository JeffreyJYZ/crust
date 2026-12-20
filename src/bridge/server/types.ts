/**
 * The bridge's public shapes. `server.ts` re-exports them, so importers keep
 * using `@/bridge/server.ts`.
 */

import type { HandlerSource } from "../../plugins/registry";
import type { SecurityConfig } from "../../config/types.ts";
import type { HandlerTable } from "./handlers.ts";

export type AssetTable = Record<string, string | Uint8Array | ArrayBuffer | Blob>;

/** A started bridge's address and its credential together, a page needs both to be served. */
export interface BridgeTarget {
	readonly url: string;
	readonly token: string;
	/**
	 * Issue a document token bound to a label, when the target carries the live bridge. `windowUrl`
	 * mints host-side through this so the first navigation already presents a per-document token and
	 * the document serves in one request. Absent on test doubles, which fall back to `token` (the
	 * seed) and the handler's redirect mint.
	 */
	mintPageToken?(label?: string): string;
	/**
	 * Revoke every document token bound to `label` and detach the event streams opened with one.
	 * The runtime wires this into the platform's window-close watch so *every* close path, the
	 * command, the title-bar button, a quit, a webview crash, revokes, not only the one that goes
	 * through `window.close`.
	 */
	readonly revokeWindow?: (label: string) => number;
}

export interface StartBridgeOptions {
	/** Plugins, a registry, or a flat `"plugin.command"` handler table. */
	handlers: HandlerSource;
	/**
	 * How long an invoke may wait for a handler registered after start, in ms. `0` (the default)
	 * waits not at all, so a bridge opts in only when plugins mount while the page loads.
	 * Registration is absent-only, and expiry answers the same `unknown-command` as always.
	 */
	handlerWaitMs?: number;
	/** Override the policy. Defaults to `DEFAULT_CSP` plus the response's own script nonce. */
	csp?: string;
	/** Origins allowed to call from another origin (`crust dev` / Vite). */
	devOrigin?: string | readonly string[] | null;
	/**
	 * The bridge's `Bun.serve` mode. Bun 1.5 defaults a serve to production; the bridge always ran
	 * development mode, so the default stays `true` and only a caller that wants the production
	 * mode passes `false`. Pinned explicitly so Bun 1.4 and 1.5 serve identically.
	 */
	development?: boolean;
	/** `security` from the config: the capability table the invoke path checks. Absent allows everything. */
	security?: Pick<SecurityConfig, "capabilities" | "grants">;
	/** `windows` from the config: the labels a page-initiated create is allowed to name. */
	windows?: readonly { label: string }[];
	/** Built frontend embedded in the binary: request path -> body. */
	assets?: AssetTable;
	/** Built frontend on disk, for development and for `crust build` output. */
	root?: string;
	/** Explicit document, ahead of `assets["/index.html"]` and `root/index.html`. */
	indexHtml?: string;
	/**
	 * Entry document served as a `--site` SPA fallback for a missing path whose request accepts
	 * `text/html`. A path relative to the asset directory, e.g. `"index.html"`. Absent is strict
	 * serving: a missing path keeps its refusal, which is every app that never asks for this.
	 */
	spaFallback?: string;
	/** Bind port. `0` (the default) asks the OS for an ephemeral one. */
	port?: number;
}

export interface BridgeHandle {
	readonly port: number;
	readonly token: string;
	readonly url: string;
	/**
	 * The invoke handler table, still live after start. A command mounted later calls
	 * `register`; it is absent-only, so it can never replace a command already registered.
	 */
	readonly handlers: HandlerTable;
	/**
	 * Issue a document token bound to `label` (main when omitted). The runtime calls this once,
	 * at the moment the bridge is bound, to give the dev page a credential that can invoke but
	 * can never seed a document for a label of its choosing.
	 */
	mintPageToken(label?: string): string;
	/** How many document tokens have been issued, for tests that must prove a refusal minted none. */
	documentTokenCount(): number;
	/** Push an event to every connected page. */
	emit(event: string, data: unknown): void;
	/** Revoke a closed window's document tokens and end their event streams; returns how many. */
	revokeWindow(label: string): number;
	stop(): Promise<void>;
	readonly server: ReturnType<typeof Bun.serve>;
}
