import { describe, expect, test } from "bun:test";
import type { DarwinSetInput } from "@/runtime-plugins-darwin-set";
import { corePlugins } from "@/plugins/core";
import { createBrowserPlugin } from "@/plugins/browser";
import { createPerfPlugin } from "@/plugins/perf";
import { createPtyPlugin } from "@/plugins/pty";
import { createPreviewPlugin } from "@/plugins/preview";
import { createShellPlugin } from "@/plugins/shell";
import { createSidecarPlugin } from "@/plugins/sidecar";
import { createSingleInstancePlugin } from "@/plugins/single-instance";
import { testingPlugin } from "@/plugins/testing";
import { windowPlugin, windowStatePlugin } from "@/plugins";
import { createAppNamespacePlugin } from "@/runtime-app-namespace";
import { featurePlugins } from "@/runtime-feature-plugins";
import { platformKeychainPlugin } from "@/runtime-keychain";
import { nonDarwinPlugins, nonDarwinScreenPlugin } from "@/runtime-non-darwin";
import { darwinLazyPlugins } from "@/runtime-plugins-darwin-set";
import { commandSupport, commands, namespaces, supportFor, supports, tables } from "./support";

const PLATFORMS: readonly NodeJS.Platform[] = ["darwin", "win32", "linux"];

/** The names the registration modules actually wire, independent of support.ts's own list. */
function registeredNames(): Set<string> {
	const list = [
		...corePlugins,
		...nonDarwinPlugins,
		nonDarwinScreenPlugin("linux"),
		...darwinLazyPlugins({} as DarwinSetInput),
		...featurePlugins({ pty: {}, preview: {}, browser: {} }),
		platformKeychainPlugin(),
		createAppNamespacePlugin(),
		createSingleInstancePlugin(),
		testingPlugin,
		createPerfPlugin(),
		createShellPlugin({}),
		createSidecarPlugin({}),
		createBrowserPlugin(undefined),
		createPreviewPlugin({}),
		createPtyPlugin({}, "darwin"),
		windowPlugin,
		windowStatePlugin,
	];
	return new Set(list.map((plugin) => plugin.name));
}

describe("migrate support table", () => {
	test("namespaces covers every registered namespace", () => {
		const reported = new Set(namespaces());
		for (const name of registeredNames()) {
			expect(reported.has(name), `${name} missing from namespaces()`).toBe(true);
		}
	});

	test("every registered namespace and command is covered on every platform class", () => {
		for (const name of registeredNames()) {
			const all = commands(name);
			expect(all.length, `${name} has no command surface`).toBeGreaterThan(0);
			for (const command of all) {
				for (const platform of PLATFORMS) {
					expect(["real", "partial", "none", "unknown"]).toContain(
						supports(name, command, platform),
					);
				}
			}
			for (const platform of PLATFORMS) {
				const split = commandSupport(name, platform);
				expect(split.works.length + split.refuses.length).toBe(all.length);
				expect(new Set([...split.works, ...split.refuses]).size).toBe(all.length);
			}
		}
	});

	test("no stale namespace, command or platform in the static tables", () => {
		const t = tables();
		for (const [name, value] of Object.entries(t.bareOn)) {
			expect(namespaces()).toContain(name);
			for (const platform of value.split(" ")) {
				expect(PLATFORMS.some((known) => known === platform)).toBe(true);
			}
		}
		for (const [name, value] of Object.entries(t.noneEverywhere)) {
			expect(namespaces()).toContain(name);
			for (const command of value.split(" ")) expect(commands(name)).toContain(command);
		}
		for (const table of [t.noneOn, t.realOnBare]) {
			for (const [key, value] of Object.entries(table)) {
				const name = key.split(".")[0] ?? "";
				const command = key.slice(name.length + 1);
				expect(commands(name)).toContain(command);
				for (const platform of value.split(" ")) {
					expect(PLATFORMS.some((known) => known === platform)).toBe(true);
				}
			}
		}
	});

	test("darwin-only namespaces: menu, shortcut, theme", () => {
		for (const name of ["menu", "shortcut", "theme"]) {
			expect(supportFor(name, "darwin")).toBe("real");
			for (const platform of ["win32", "linux"] as const) {
				expect(supportFor(name, platform)).toBe("none");
			}
		}
	});

	test("all-platform namespaces: tray, window, fs", () => {
		const rows = [
			["tray", "setTitle"],
			["window", "create"],
			["fs", "readTextFile"],
		] as const;
		for (const platform of PLATFORMS) {
			for (const [name, command] of rows) {
				const verdict = supports(name, command, platform);
				expect(verdict, `${name}.${command} on ${platform}`).not.toBe("none");
				expect(verdict, `${name}.${command} on ${platform}`).not.toBe("unknown");
				expect(commandSupport(name, platform).works).toContain(command);
			}
		}
	});

	test("power and downloads refuse on windows but work on darwin", () => {
		for (const [name, command] of [
			["power", "state"],
			["downloads", "list"],
		] as const) {
			expect(supports(name, command, "win32")).toBe("none");
			expect(supports(name, command, "darwin")).toBe("real");
		}
	});

	test("crash-reporter is partial as a namespace while configure itself is real", () => {
		for (const platform of ["win32", "linux"] as const) {
			expect(supportFor("crash-reporter", platform)).toBe("partial");
			expect(supports("crash-reporter", "configure", platform)).toBe("real");
			expect(supports("crash-reporter", "last", platform)).toBe("none");
			expect(commandSupport("crash-reporter", platform).works).toContain("configure");
		}
		expect(supportFor("crash-reporter", "darwin")).toBe("real");
	});

	test("a working command is real everywhere, even where a sibling refuses", () => {
		for (const platform of PLATFORMS) {
			expect(supports("window", "create", platform)).toBe("real");
			expect(supports("window", "list", platform)).toBe("real");
		}
		expect(supports("window", "capture", "win32")).toBe("none");
		for (const platform of ["darwin", "linux"] as const) {
			expect(supports("window", "capture", platform)).toBe("real");
		}
		expect(supportFor("window", "win32")).toBe("partial");
		expect(supportFor("window", "darwin")).toBe("real");
	});

	test("unknown means the registry says nothing", () => {
		expect(supports("not-a-plugin", "go", "darwin")).toBe("unknown");
		expect(supports("fs", "not-a-command", "darwin")).toBe("unknown");
		expect(supportFor("fs", "freebsd")).toBe("unknown");
		expect(supports("fs", "readTextFile", "freebsd")).toBe("unknown");
	});
});
