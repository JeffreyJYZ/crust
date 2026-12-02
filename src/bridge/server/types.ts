/**
 * The bridge's public shapes. `server.ts` re-exports them, so importers keep
 * using `@/bridge/server.ts`.
 */

import type { HandlerSource } from "../../plugins/registry";
import type { SecurityConfig } from "../../config/types.ts";

export type AssetTable = Record<string, string | Uint8Array | ArrayBuffer | Blob>;

/** A started bridge's address and its credential together — a page needs both to be served. */
export interface BridgeTarget {
	readonly url: string;
	readonly token: string;
	/**
	 * Revoke every document token bound to `label` and detach the event streams opened with one.
	 * The runtime wires this into the platform's window-close watch so *every* close path — the
	 * command, the title-bar button, a quit, a webview crash — revokes, not only the one that goes
	 * through `window.close`.
	 */
	readonly revokeWindow?: (label: string) => number;
}

export interface StartBridgeOptions {
	/** Plugins, a registry, or a flat `"plugin.command"` handler table. */
	handlers: HandlerSource;
	/** Override the policy. Defaults to `DEFAULT_CSP` plus the response's own script nonce. */
	csp?: string;
	/** Origins allowed to call from another origin (`crust dev` / Vite). */
	devOrigin?: string | readonly string[] | null;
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
	/** Bind port. `0` (the default) asks the OS for an ephemeral one. */
	port?: number;
}

export interface BridgeHandle {
	readonly port: number;
	readonly token: string;
	readonly url: string;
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
