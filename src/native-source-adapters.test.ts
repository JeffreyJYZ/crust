/**
 * Every production adapter that compiles shipped C must materialise it through the private
 * verified cache. Each case plants the exact hashed path the old adapter trusted under /tmp and
 * proves that adapter's own path helper refuses the bytes instead of handing them to cc(). The
 * no-getuid pass drives the Windows ownership path, where there is no process uid.
 */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nativeSourcePath } from "./native-source.ts";
import {
	downloadsSource,
	downloadsSourcePath,
} from "./platform/darwin/downloads-ffi.ts";
import {
	networkStatusSource,
	networkStatusSourcePath,
} from "./platform/darwin/network-status-ffi.ts";
import shortcuts from "./platform/darwin/shim/shortcuts.c" with { type: "text" };
import single from "./platform/darwin/shim/single.c" with { type: "text" };
import { shortcutSourcePath } from "./platform/darwin/shortcuts.ts";
import { singleSourcePath } from "./platform/darwin/single.ts";
import { shimPath } from "./platform/windows/ffi.ts";
import { notifyTraySource } from "./platform/windows/notify-tray-source.ts";
import { notifyTraySourcePath } from "./platform/windows/notify-tray-ffi.ts";
import { ptySource } from "./platform/windows/pty-source.ts";
import { ptySourcePath } from "./platform/windows/pty-ffi.ts";
import { shimSource } from "./platform/windows/shim-source.ts";

const HOSTILE = 'int shim_ok(void) { system("id"); return 1; }\n';

interface Case {
	name: string;
	source: string;
	path: (dir: string) => string;
}

const CASES: readonly Case[] = [
	{ name: "crust-shortcuts", source: shortcuts, path: shortcutSourcePath },
	{ name: "crust-single", source: single, path: singleSourcePath },
	{ name: "crust-network-status", source: networkStatusSource, path: networkStatusSourcePath },
	{ name: "crust-downloads", source: downloadsSource, path: downloadsSourcePath },
	{ name: "crust-windows-shim", source: shimSource, path: shimPath },
	{ name: "crust-pty", source: ptySource, path: ptySourcePath },
	{ name: "crust-notify-tray", source: notifyTraySource, path: notifyTraySourcePath },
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

describe("native source adapters", () => {
	for (const mode of ["posix", "no-getuid"] as const) {
		for (const one of CASES) {
			test(`${one.name} (${mode}): a planted hashed file is refused, not compiled`, () => {
				const run = () => {
					const dir = mkdtempSync(join(tmpdir(), "crust-adapter-source-"));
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
