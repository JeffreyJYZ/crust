/**
 * The live proof for `crust:testing`: a real `WKWebView`, a real page, a real click and a real
 * `type`, read back through `query`, plus the console tap capturing a line the page logged before
 * any command ran.
 *
 * Nothing is activated and no cursor moves: the app is built with `activate: "never"`, the window is
 * borderless and ordered front off every display (-4000, -4000), which is the arrangement
 * `network-probe.ts` measured as "visible to WebKit, appears nowhere". Focus is still handed back at
 * the end, because a probe that leaves the human looking at a test window is a defect whether or not
 * the window was theirs. The boot and every SPI hold live in `testing-live-harness.ts`.
 */

import { afterAll, describe, expect, test } from "bun:test";

import { captureFrontmost, restoreFocus } from "../../scripts/harness/focus";
import { CrustError } from "../bridge/errors";
import { isNotImplemented } from "./define.ts";
import { occlusionSelectorAvailable } from "./testing-live-occlusion.ts";
import { startLivePage } from "./testing-live-harness.ts";

const LIVE_NAME = "click, type and console work in a real WKWebView";
const SKIP_NAME = `${LIVE_NAME}, skipped: private WebKit _setWindowOcclusionDetectionEnabled: is unavailable on this macOS, so the occluded page draws no frames and no evaluate can be trusted`;
const occlusionAvailable = await occlusionSelectorAvailable();

const before = process.platform === "darwin" ? await captureFrontmost() : undefined;

describe("a live page", () => {
	test.skipIf(!occlusionAvailable)(
		occlusionAvailable ? LIVE_NAME : SKIP_NAME,
		async () => {
			if (process.platform !== "darwin") {
				// A platform with no WKWebView cannot evaluate at all; the plugin's refusal is proven in
				// testing.test.ts, so there is nothing live to measure here.
				expect(true).toBe(true);
				return;
			}
			const live = await startLivePage();
			// The harness pins its page server to development mode (Bun 1.5 defaults a serve to
			// production); the console tap and evaluate callbacks are the diagnostics this reads.
			expect(live.server.development).toBe(true);
			const { setTestingTimeoutFrames, setTestingTimeoutSignals, darwinTestingAdapter } =
				await import("./testing-darwin.ts");
			const { createTestingPlugin } = await import("./testing.ts");
			let plugin: ReturnType<typeof createTestingPlugin>;
			try {
				// The boot's own facts: a handle, the script installed, and every private-SPI hold
				// taken. A boot that silently skipped one answers a webview handle and every later
				// command then fails for the wrong reason, so these are asserted before any command.
				expect(live.facts.web).toBeGreaterThan(0);
				expect(live.facts.scriptInstalled).toBeGreaterThan(0);
				expect(live.facts.window).toBeGreaterThan(0);
				expect(live.facts.composited).toBe(true);
				expect(live.facts.keptAwake).toBe(1);
				expect(live.facts.occlusionDisabled).toBe(true);
				expect(live.facts.occlusionHolds).toBe(1);
				expect(live.facts.occlusionReasserted).toBe(1);
				expect(live.facts.loaded).toBe(1);
				plugin = createTestingPlugin(
					darwinTestingAdapter((label) => {
						if (label !== undefined && label !== "main") {
							throw new CrustError("bad-request", `no window labelled ${label}`);
						}
						return live.web;
					}),
				);
				setTestingTimeoutFrames(live.frames);
				setTestingTimeoutSignals(live.signals());

				const ready = await plugin.commands.waitFor({
					selector: "#go",
					timeoutMs: 8000,
				});
				expect(ready).toMatchObject({ ok: true, found: true });

				const clicked = await plugin.commands.click({
					selector: "#go",
				});
				expect(clicked).toEqual({
					ok: true,
					clicked: true,
					verified: true,
				});
				const out = await plugin.commands.query({ selector: "#out" });
				expect(out).toMatchObject({
					ok: true,
					exists: true,
					text: "clicked",
				});

				const typed = await plugin.commands.type({
					selector: "#name",
					text: "hello",
				});
				expect(typed).toEqual({ ok: true, value: "hello" });
				const field = await plugin.commands.query({
					selector: "#name",
				});
				expect(field).toMatchObject({ ok: true, value: "hello" });
				const state = await plugin.commands.query({
					selector: "#state",
				});
				expect(state).toMatchObject({ ok: true, text: "hello" });

				// The control, in the same page: a plain assignment keeps the tracker in step, so the
				// framework never hears about it, which is the trap `type` exists to avoid.
				await live.evaluate(
					`document.getElementById("name").value = "direct"; document.getElementById("name").dispatchEvent(new Event("input")); "ok"`,
				);
				const after = await plugin.commands.query({
					selector: "#state",
				});
				expect(after).toMatchObject({ ok: true, text: "hello" });

				// The completion is the regression, not a boolean on whatever the page said: a page
				// that never answers times out here, so this still fails for a genuinely dead page.
				const trivial = await live.evaluate("String(2 + 2)");
				expect(trivial).toBe("4");

				const captured = await plugin.commands.console({});
				expect(isNotImplemented(captured)).toBe(false);
				expect("hooked" in captured && captured.hooked).toBe(true);
				const lines =
					"entries" in captured
						? captured.entries.map((entry) => entry.args.join(" "))
						: [];
				expect(lines).toContain("page ready");
			} finally {
				live.stop();
			}
			// Must exceed the product's 30 s liveness budget plus the remaining commands. This is not
			// a way to hide a failure: a page that never answers still fails at the eval deadline, and
			// that case is asserted without a webview in testing-eval-deadline.test.ts.
		},
		90_000,
	);
});

afterAll(async () => {
	await restoreFocus(before);
});
