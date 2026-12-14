import { describe, expect, test } from "bun:test";
import { linuxRuntimeChecks, platformCheck, windowsRuntimeChecks } from "./platform-checks.ts";
import { checkEnvironment } from "./environment.ts";
import { mkdtemp, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

describe("platformCheck", () => {
	test("darwin supported arch is ok", () => {
		expect(platformCheck("darwin", "arm64").status).toBe("ok");
		expect(platformCheck("darwin", "x64").status).toBe("ok");
	});
	test("darwin unsupported arch fails", () => {
		expect(platformCheck("darwin", "ia32").status).toBe("fail");
	});
	test("linux supported arch is ok", () => {
		expect(platformCheck("linux", "x64").status).toBe("ok");
		expect(platformCheck("linux", "arm64").status).toBe("ok");
	});
	test("windows supported arch is ok", () => {
		expect(platformCheck("win32", "x64").status).toBe("ok");
	});
	test("unknown platform fails rather than passing", () => {
		expect(platformCheck("freebsd", "x64").status).toBe("fail");
	});
});

describe("linuxRuntimeChecks", () => {
	test("libraries present: gtk/webkit pass", () => {
		const checks = linuxRuntimeChecks({ linuxProbe: () => true, linuxShimPresent: true });
		const gtk = checks.find((c) => c.name === "gtk/webkit");
		expect(gtk?.status).toBe("ok");
	});
	test("prebuilt shim present: libc is a note", () => {
		const checks = linuxRuntimeChecks({ linuxProbe: () => true, linuxShimPresent: true });
		const libc = checks.find((c) => c.name === "libc");
		expect(libc?.status).toBe("note");
	});
	test("a missing library fails and names the symbol and install line", () => {
		const checks = linuxRuntimeChecks({
			linuxProbe: (entry) => entry.symbol !== "g_main_context_iteration",
		});
		const gtk = checks.find((c) => c.name === "gtk/webkit");
		expect(gtk?.status).toBe("fail");
		expect(gtk?.detail).toContain("g_main_context_iteration");
		expect(gtk?.detail).toContain("apt install");
	});
	test("prebuilt shim absent and compile probe errors: libc fails translated", () => {
		const checks = linuxRuntimeChecks({
			linuxProbe: () => true,
			linuxShimPresent: false,
			linuxCompile: () => {
				throw new Error("library c not found");
			},
		});
		const libc = checks.find((c) => c.name === "libc");
		expect(libc?.status).toBe("fail");
		expect(libc?.detail).toContain("glibc-devel");
	});
	test("unknown probe result is a note, not a pass", () => {
		const checks = linuxRuntimeChecks({ linuxProbe: () => true });
		const libc = checks.find((c) => c.name === "libc");
		expect(libc?.status).toBe("note");
	});
});

describe("windowsRuntimeChecks", () => {
	test("WebView2 present", () => {
		const checks = windowsRuntimeChecks({
			windowsReport: { buildNumber: "10.0", loader: true, coreVersion: "1.0" },
		});
		const wv = checks.find((c) => c.name === "webview2");
		expect(wv?.status).toBe("ok");
	});
	test("WebView2 absent", () => {
		const checks = windowsRuntimeChecks({
			windowsReport: { buildNumber: "10.0", loader: false },
		});
		const wv = checks.find((c) => c.name === "webview2");
		expect(wv?.status).toBe("fail");
		expect(wv?.detail).toContain("WebView2Loader.dll");
	});
	test("no report is a note, not a pass", () => {
		const checks = windowsRuntimeChecks({});
		const wv = checks.find((c) => c.name === "webview2");
		expect(wv?.status).toBe("note");
	});
});

describe("checkEnvironment darwin floor", () => {
	test("macos floor and arch check unchanged", async () => {
		const dir = await mkdtemp(join(tmpdir(), "crust-doc-"));
		await mkdir(join(dir, "src"), { recursive: true });
		await writeFile(
			join(dir, "crust.config.ts"),
			`export default { app: { id: "a", name: "a", version: "1" }, windows: [{ label: "main" }], build: { minimumSystemVersion: "14.0" } };\n`,
			"utf8",
		);
		await writeFile(join(dir, "main.ts"), "await app.run();\n", "utf8");
		const env = await checkEnvironment(
			{ dir },
			{ platform: "darwin", arch: "arm64", osVersion: "15.0" },
		);
		const platform = env.checks.find((c) => c.name === "platform");
		const macos = env.checks.find((c) => c.name === "macos");
		expect(platform?.status).toBe("ok");
		expect(platform?.detail).toBe("darwin arm64");
		expect(macos?.status).toBe("ok");
	});
	test("darwin unsupported arch fails", async () => {
		const dir = await mkdtemp(join(tmpdir(), "crust-doc-"));
		const env = await checkEnvironment({ dir }, { platform: "darwin", arch: "ia32" });
		const platform = env.checks.find((c) => c.name === "platform");
		expect(platform?.status).toBe("fail");
	});
	test("unknown platform fails", async () => {
		const dir = await mkdtemp(join(tmpdir(), "crust-doc-"));
		const env = await checkEnvironment({ dir }, { platform: "freebsd", arch: "x64" });
		const platform = env.checks.find((c) => c.name === "platform");
		expect(platform?.status).toBe("fail");
	});
});
