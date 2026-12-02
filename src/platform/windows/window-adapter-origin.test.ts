/**
 * The Windows base-URL rule with a fake backend: a tracked foreign window must never be the base
 * for a relative child URL, because the plugin appended the document token before this resolution.
 * A real WebView2 smoke job still has to inspect the created webview URL (unprovable on macOS).
 */
import { afterEach, expect, test } from "bun:test";
import { setBridgeToken } from "@/bridge/window-identity.ts";
import { createWindowPlugin } from "@/plugins/window.ts";
import { setActiveWindowsPlatform } from "./active-platform.ts";
import { fakeBackend } from "./fake-backend.ts";
import { createPlatform } from "./platform.ts";
import { windowsWindowAdapter } from "./window-adapter.ts";

afterEach(() => {
	setActiveWindowsPlatform(undefined);
	setBridgeToken(undefined);
});

test("a tracked foreign window is never the base for a relative create", async () => {
	setBridgeToken("seed", "http://127.0.0.1:4123");
	const backend = fakeBackend();
	const platform = createPlatform({ appName: "probe" }, backend);
	await platform.start();
	platform.createWindow({ label: "main", url: "http://127.0.0.1:4123/?window=main" });
	const commands: Record<string, (args: unknown) => unknown> = createWindowPlugin(
		windowsWindowAdapter(() => platform),
	).commands as never;
	commands.close?.({ label: "main" });
	commands.create?.({ label: "foreign", url: "https://foreign.example/" });
	expect(commands.create?.({ label: "child", url: "/next?token=secret" })).toMatchObject({
		ok: false,
		code: "handler-error",
	});
	expect(backend.calls.filter((call) => call.startsWith("webview_new:"))).toEqual([
		"webview_new:http://127.0.0.1:4123/?window=main",
		"webview_new:https://foreign.example/",
	]);
});
