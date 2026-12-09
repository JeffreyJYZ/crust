/**
 * `crust-net` used to be dead in a built app: the runtime built the plugin with no configuration, so
 * `install` refused before it reached WebKit, and the one configuration windows use was never handed
 * over. This file pins the wiring and, on macOS, the ordering, the scheme is claimed on the shared
 * configuration before the first webview, and the plugin's later install reuses that registration
 * instead of asking WebKit for a second handler (which raises rather than returning false).
 *
 * The wiring test used to search `runtime-plugins-darwin.ts` for the exact call, and a file split
 * moved that call to `runtime-plugins-darwin-set.ts`, which broke the search while the behaviour was
 * untouched. It now installs the plugin the runtime would build and reads the answer, so a later
 * split cannot fail a guard that only ever looked at one file.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { NETWORK_SCHEME } from "@/plugins/network-types";
import { darwinNetworkPlugin } from "@/runtime-network";
import { darwinLazyPlugins } from "../../runtime-plugins-darwin-set.ts";
import { darwinNetworkAdapter } from "./network.ts";
import { installNetwork, primeNetwork } from "./network-registration.ts";
import { webviewConfiguration } from "./webview-configuration.ts";

const read = (file: string): string => readFileSync(join(import.meta.dir, file), "utf8");
const notDarwin = process.platform !== "darwin";
const ctx = { emit: () => {} };

/**
 * The plugin set the darwin runtime hands `mountNativePlugins`, with stand-ins for the fields the
 * `network` entry never reads. Nothing here is built until a command is touched, which is the point.
 */
function lazyDarwinSet() {
	return darwinLazyPlugins({
		appRoot: "/tmp/crust-network-wiring",
		appId: "land.jyz.network-wiring",
		fsScope: undefined,
		guard: undefined,
		crashNative: {
			arm: () => ({ armed: false, status: -1, reason: "test" }),
			disarm: () => ({ armed: false, status: -1, reason: "test" }),
		},
		webviewFor: () => null,
		windowAdapter: () => ({}) as never,
	});
}

describe("the macOS runtime wires the interceptor", () => {
	test.skipIf(notDarwin)(
		"the deferred network plugin installs on the shared WKWebViewConfiguration",
		async () => {
			const network = lazyDarwinSet().find((plugin) => plugin.name === "network");
			expect(network).toBeDefined();
			// Reading a command is what builds the deferred plugin. A `registered` answer proves the
			// adapter was handed a real configuration, not left with none to refuse.
			const answer = await network?.commands.rules?.({}, ctx);
			expect(answer).toMatchObject({ scheme: NETWORK_SCHEME, registered: true });
		},
	);

	test("an explicit configuration reaches the adapter instead of the shared one", async () => {
		const answer = await darwinNetworkPlugin({ configuration: () => 0 }).commands.rules?.(
			{},
			ctx,
		);
		expect(answer).toMatchObject({
			registered: false,
			reason: expect.stringContaining("WKWebViewConfiguration"),
		});
	});

	test("the shared configuration claims the scheme at creation, before any webview", () => {
		const source = read("webview-configuration.ts");
		const prime = source.indexOf("primeNetwork(configuration, NETWORK_SCHEME)");
		const done = source.lastIndexOf("return configuration;");
		expect(prime).toBeGreaterThan(-1);
		expect(prime).toBeLessThan(done);
	});

	test("an adapter with no configuration still refuses instead of guessing one", () => {
		const landed = darwinNetworkAdapter().install(NETWORK_SCHEME, () => ({ action: "block" }));
		expect(landed.ok).toBe(false);
		expect(landed.reason).toContain("WKWebViewConfiguration");
	});

	test.skipIf(notDarwin)(
		"registering twice on the same configuration is a no-op, not an abort",
		() => {
			const configuration = webviewConfiguration();
			expect(configuration).toBeGreaterThan(0);
			expect(primeNetwork(configuration, NETWORK_SCHEME)).toEqual({
				ok: true,
				reason: "registered",
			});
			expect(
				installNetwork(configuration, NETWORK_SCHEME, () => ({ action: "block" })),
			).toEqual({ ok: true, reason: "registered" });
		},
	);

	test("a null configuration is refused by name", () => {
		expect(primeNetwork(0, NETWORK_SCHEME).reason).toContain("WKWebViewConfiguration");
	});
});
