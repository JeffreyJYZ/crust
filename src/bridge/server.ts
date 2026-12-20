/**
 * The bridge server: `Bun.serve` on loopback, one token, one origin check. Measured on Bun 1.4.4 / macOS 27.0.1 (`research/bridge.md`): round-trip median 0.119 ms and p99 1.276 ms over 200 fresh-socket calls against a 0.0005 ms same-process floor, 0.045 ms on a reused connection, an ephemeral bind in 0.11 ms, a stopped bridge rebinding in 0.45 ms, SSE 20/20 frames in order at a 20.38 ms median gap, and 1 MB bodies at 2.4 ms JSON / 1.8 ms binary.
 * Security posture: ephemeral port + per-launch bearer token + an Origin check that refuses a *present* and foreign header and allows an absent one (a browser always sends `Origin` on a cross-origin request; WebKitGTK's `EventSource` sends none on a same-origin GET) + an explicit CSP. Loopback is reachable by any local process, so the token is what actually protects IPC, and the document route, which carries that token in its inline bootstrap, *requires the same token in its own query string* before it will serve anything, so fetching `/` yields a `401` rather than a credential. The residual is a process that can read the app's own launch arguments, its temp handshake at `devHandshakePath()` (0600) or the page's URL: those hold the token by design, and the boundary is the OS account.
 */

import { handlerMap } from "../plugins/registry-handlers";
import { PluginRegistry } from "../plugins/registry";
import { CrustError } from "./errors";
import { HOST, normalizeDevOrigins } from "./server/cors.ts";
import { Events } from "./server/events.ts";
import type { BridgePluginContext } from "./server/event-scope.ts";
import { createHandler, EVENTS_PATH, INVOKE_PATH } from "./server/handler.ts";
import { compileCapabilities } from "./server/capabilities.ts";
import { augmentSecurityForTestRun } from "./server/test-grants.ts";
import { createRequestLimiter } from "./server/concurrency.ts";
import { createRunner } from "./server/invoke.ts";
import { createDocumentTokenLedger, mintDocumentToken } from "./server/document-tokens.ts";
import { HandlerTable } from "./server/handlers.ts";
import { createWindowCreatePolicy } from "./server/window-create-policy.ts";
import type { BridgeHandle, StartBridgeOptions } from "./server/types.ts";
import { DEFAULT_WINDOW_LABEL } from "./window-identity.ts";

export { HOST, EVENTS_PATH, INVOKE_PATH };
export { HandlerTable } from "./server/handlers.ts";
export type { AssetTable, BridgeHandle, BridgeTarget, StartBridgeOptions } from "./server/types.ts";

/**
 * The measured policy, verbatim. `connect-src 'self'` is the line that lets the
 * page call the bridge and hold the event stream open; without it every invoke
 * is a CSP violation in the console rather than a network error.
 *
 * The document route does not use this string as-is: `documentResponse` builds
 * `defaultCsp(nonce)` so the injected bootstrap is the only inline script the
 * page may run. See `server/csp.ts`.
 */
export { DEFAULT_CSP, defaultCsp } from "./server/csp.ts";

/**
 * Start the bridge. `port: 0` lets the OS choose, so two instances cannot collide, and the returned `port` is the real one. `stop()` closes every event stream and releases the port immediately (measured rebind 0.45 ms); a stopped bridge does not keep the process alive.
 */
export function startBridge(options: StartBridgeOptions): BridgeHandle {
	// The table stays live after start: a plugin mounted while the page loads registers into it,
	// and an invoke that beats the mount waits `handlerWaitMs` instead of refusing (handlers.ts).
	// A registry also answers keys it has not listed, which is how a plugin built on first use is
	// reached without building it at launch.
	const source = options.handlers;
	const lookup =
		source instanceof PluginRegistry ? (key: string) => source.handler(key) : undefined;
	const handlers = new HandlerTable(handlerMap(source), options.handlerWaitMs, lookup);
	if (handlers.size === 0 && (source instanceof PluginRegistry ? source.size === 0 : true)) {
		throw new CrustError("bad-request", "startBridge needs at least one handler");
	}
	const token = crypto.randomUUID();
	const devOrigins = normalizeDevOrigins(options.devOrigin);
	const events = new Events();
	let port = options.port ?? 0;

	const emit = (event: string, data: unknown, label?: string): void =>
		events.emit(event, data, label);
	const ctx: BridgePluginContext = {
		emit,
		emitScoped: emit,
		revokeDocumentTokens(label) {
			// The command path calls this the moment its own `-close` returned, so the token is dead
			// before the 250 ms poll would notice. Both this and `revokeWindow` run through the same
			// ledger mutation, which is idempotent: `forgetLabel` on a label already forgotten
			// returns an empty list, so the second caller is a no-op rather than a double revoke.
			const revoked = ledger.forgetLabel(label);
			for (const token of revoked) events.revokeToken(token);
		},
	};
	// Resolved once at start, never per call: the invoke path reads a compiled table, so a request
	// costs one map lookup plus up to a few literal compares, and the config cannot be mutated
	// underneath a running bridge.
	const capabilities = compileCapabilities(
		augmentSecurityForTestRun(options.security, options.windows),
	);
	// A token's authority is fixed when it is issued. The process token is bound to the default
	// window for the dev-server path (Vite served that page, so the bridge saw no `?window=`); the
	// document route binds a fresh token per document because one shared token would let any page
	// claim another window's grants. Labels are never taken from an invoke body.
	const labels = new Map<string, string | undefined>();
	labels.set(token, DEFAULT_WINDOW_LABEL);
	const ledger = createDocumentTokenLedger(labels);
	// Page-initiated creates are checked here, where the config, grants and ledger meet. The seed
	// stays in `app-windows.ts` for host-initiated windows and never reaches this policy.
	const windowPolicy = createWindowCreatePolicy(
		options.windows,
		options.security,
		capabilities,
		ledger,
	);
	const state = {
		options,
		// Only the app's own override: the document route builds the default policy per response so
		// it can carry a nonce the bootstrap shares.
		csp: options.csp,
		token,
		devOrigins,
		events,
		labels,
		ledger,
		limiter: createRequestLimiter(),
		port: () => port,
		run: createRunner(handlers, ctx, capabilities, windowPolicy),
	};

	// Bun 1.5 defaults a serve to production (`server.development` reads false when the option is
	// unset, measured on 1.5.0); the bridge always ran development mode, and no crust caller sets
	// NODE_ENV=production, so the mode is pinned here instead of left to the new default.
	const server = Bun.serve({
		hostname: HOST,
		port,
		// Bun's 10 s default cuts an idle event stream mid-flight (measured trap 2).
		idleTimeout: 0,
		development: options.development ?? true,
		fetch: createHandler(state),
	});

	port = server.port ?? port;

	return {
		port,
		token,
		url: `http://${HOST}:${port}`,
		server,
		emit,
		handlers,
		/**
		 * One close path for every way a window can die. The title-bar button never runs
		 * `window.close`, so revocation cannot live in that handler alone (8.5.1);
		 * `watchWindows` calls this for every label that leaves the live set, and the command
		 * path calls it too because it knows the close succeeded before the poll would notice.
		 */
		revokeWindow(label: string): number {
			const revoked = ledger.forgetLabel(label);
			for (const token of revoked) events.revokeToken(token);
			return revoked.length;
		},
		mintPageToken: (label) => mintDocumentToken(ledger, label),
		documentTokenCount: () => ledger.count(),
		async stop() {
			events.stop();
			await server.stop(true);
		},
	};
}
