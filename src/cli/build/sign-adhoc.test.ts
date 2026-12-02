import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CrustConfig } from "@/config";
import type { AssembledApp } from "@/packaging/app";
import { signAdhoc } from "./sign-adhoc";

/**
 * The defect: a failed ad-hoc sign threw after `assembleApp` had renamed the staged tree into
 * `dist/<name>.app`, so `crust build` exited 1 and left an unsigned (or half-signed) bundle on
 * disk that `crust package`/`doctor` read as built. The assertion is the on-disk state, not the
 * error text: a failure must leave nothing shippable behind.
 */

const roots: string[] = [];

afterEach(async () => {
	await Promise.all(roots.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const CONFIG = {
	app: { id: "land.jyz.example", name: "Example", version: "0.1.0" },
	windows: [{ label: "main" }],
} as CrustConfig;

const WITH_SIDECAR = {
	...CONFIG,
	build: { sidecars: ["bin/tool"] },
} as CrustConfig;

/** A bundle as `assembleApp` leaves it: `Contents/MacOS` with an executable already in place. */
async function assembled(): Promise<AssembledApp> {
	const root = await mkdtemp(join(tmpdir(), "crust-sign-adhoc-"));
	roots.push(root);
	const appPath = join(root, "dist", "Example.app");
	const macos = join(appPath, "Contents", "MacOS");
	await mkdir(join(macos, "bin"), { recursive: true });
	const executablePath = join(macos, "crust-app");
	await writeFile(executablePath, "binary");
	await writeFile(join(macos, "bin", "tool"), "sidecar");
	return { appPath, executablePath } as AssembledApp;
}

describe("signAdhoc cleans up a bundle it could not sign", () => {
	test("a failed bundle seal removes the app directory and rethrows the codesign failure", async () => {
		const app = await assembled();
		const failure = new Error("codesign failed (exit 1): the bundle is not signed");
		await expect(
			signAdhoc(app, CONFIG, {
				sign: async () => {
					throw failure;
				},
			}),
		).rejects.toThrow("the bundle is not signed");
		expect(await stat(app.appPath).catch(() => undefined)).toBeUndefined();
	});

	test("a failed sidecar signature also removes the app directory", async () => {
		const app = await assembled();
		await expect(
			signAdhoc(app, WITH_SIDECAR, {
				exec: async () => {
					throw new Error("codesign failed (exit 1): sidecar");
				},
				sign: async (options) => ({
					appPath: options.appPath,
					mode: "adhoc",
					identity: "-",
					hardenedRuntime: false,
					entitled: false,
				}),
			}),
		).rejects.toThrow("sidecar");
		expect(await stat(app.appPath).catch(() => undefined)).toBeUndefined();
	});
});
