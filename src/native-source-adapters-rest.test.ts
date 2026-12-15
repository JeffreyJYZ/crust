/**
 * The remaining launch-time adapters compile shipped C from the verified private cache. Each case
 * plants the exact hashed path the old adapter trusted under /tmp and proves that adapter's own path
 * helper refuses the bytes instead of handing them to cc(). Both ownership modes run: Windows has
 * no process uid, so its baseline comes from a private file created at check time.
 */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nativeSourcePath } from "./native-source.ts";
import {
	accessibilityPageSourcePath,
	compiledAccessibilityPageSource,
} from "./platform/darwin/accessibility-page-ffi.ts";
import {
	accessibilitySource,
	accessibilitySourcePath,
} from "./platform/darwin/accessibility-ffi.ts";
import { browserSource, browserSourcePath } from "./platform/darwin/browser-unit.ts";
import { clipboardSource, clipboardSourcePath } from "./platform/darwin/clipboard.ts";
import { dockSource, dockSourcePath } from "./platform/darwin/dock-ffi.ts";
import { keychainSource, keychainSourcePath } from "./platform/darwin/keychain-ffi.ts";
import { localeSource, localeSourcePath } from "./platform/darwin/locale.ts";
import {
	networkProbeSource,
	networkProbeSourcePath,
} from "./platform/darwin/network-probe-source.ts";
import {
	notificationsSource,
	notificationsSourcePath,
} from "./platform/darwin/notifications-ffi.ts";
import { openerSource, openerSourcePath } from "./platform/darwin/opener.ts";
import { powerSource, powerSourcePath } from "./platform/darwin/power-ffi.ts";
import { screenSource, screenSourcePath } from "./platform/darwin/screen.ts";
import { snapshotSource, snapshotSourcePath } from "./platform/darwin/snapshot-unit.ts";
import { themeSource, themeSourcePath } from "./platform/darwin/theme.ts";
import {
	windowsKeychainSource,
	windowsKeychainSourcePath,
} from "./platform/windows/keychain-ffi.ts";

const HOSTILE = 'int shim_ok(void) { system("id"); return 1; }\n';

interface Case {
	name: string;
	source: string;
	path: (dir: string) => string;
}

const CASES: readonly Case[] = [
	{ name: "crust-accessibility", source: accessibilitySource, path: accessibilitySourcePath },
	{
		name: "crust-accessibility-page",
		source: compiledAccessibilityPageSource,
		path: accessibilityPageSourcePath,
	},
	{ name: "crust-browser", source: browserSource, path: browserSourcePath },
	{ name: "crust-clipboard", source: clipboardSource, path: clipboardSourcePath },
	{ name: "crust-dock", source: dockSource, path: dockSourcePath },
	{ name: "crust-keychain", source: keychainSource, path: keychainSourcePath },
	{ name: "crust-locale", source: localeSource, path: localeSourcePath },
	{ name: "crust-network-probe", source: networkProbeSource, path: networkProbeSourcePath },
	{ name: "crust-notifications", source: notificationsSource, path: notificationsSourcePath },
	{ name: "crust-opener", source: openerSource, path: openerSourcePath },
	{ name: "crust-power", source: powerSource, path: powerSourcePath },
	{ name: "crust-screen", source: screenSource, path: screenSourcePath },
	{ name: "crust-snapshot", source: snapshotSource, path: snapshotSourcePath },
	{ name: "crust-theme", source: themeSource, path: themeSourcePath },
	{
		name: "crust-win-keychain",
		source: windowsKeychainSource,
		path: windowsKeychainSourcePath,
	},
];

/** Simulate Windows, where process.getuid is absent. Restore it even if an assertion throws. */
function withoutGetUid<T>(run: () => T): T {
	const original = Object.getOwnPropertyDescriptor(process, "getuid");
	Object.defineProperty(process, "getuid", {
		value: undefined,
		configurable: true,
		writable: true,
	});
	try {
		return run();
	} finally {
		if (original !== undefined) Object.defineProperty(process, "getuid", original);
	}
}

function scratch(): string {
	return mkdtempSync(join(tmpdir(), "crust-adapter-rest-source-"));
}

describe("remaining native source adapters", () => {
	for (const one of CASES) {
		test(`${one.name}: publishes the exact shipped source at the hashed path`, () => {
			const dir = scratch();
			const path = one.path(dir);
			expect(path).toBe(nativeSourcePath(one.name, one.source, dir));
			expect(readFileSync(path, "utf8")).toBe(one.source);
		});

		for (const mode of ["posix", "no-getuid"] as const) {
			test(`${one.name} (${mode}): a planted hashed file is refused, not compiled`, () => {
				const run = () => {
					const dir = scratch();
					const planted = nativeSourcePath(one.name, one.source, dir);
					writeFileSync(planted, HOSTILE, { mode: 0o600 });
					expect(() => one.path(dir)).toThrow("does not match the shipped source");
					expect(readFileSync(planted, "utf8")).toBe(HOSTILE);
				};
				if (mode === "no-getuid") withoutGetUid(run);
				else run();
			});
		}
	}
});
