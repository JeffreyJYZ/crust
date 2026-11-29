import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { selectNativeAsset } from "./native-asset.ts";

async function withDir(run: (dir: string) => Promise<void>): Promise<void> {
	const dir = await mkdtemp(join(tmpdir(), "crust-native-asset-"));
	try {
		await run(dir);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

test("only the contract name is selected; MSVC byproducts are ignored", async () => {
	await withDir(async (dir) => {
		const dll = join(dir, "crust-shim-windows-x64.dll");
		for (const name of [
			"crust-shim-windows-x64.dll",
			"crust-shim-windows-x64.exp",
			"crust-shim-windows-x64.lib",
			"crust-shim-windows-x64.pdb",
			"crust-shim-windows-x64.ilk",
			"crust-shim-windows-x64.obj",
		]) {
			await writeFile(join(dir, name), "x");
		}
		expect(await selectNativeAsset(dir, "bun-windows-x64")).toEqual({ path: dll });
	});
});

test("zero is a Windows fallback and a release failure everywhere else", async () => {
	await withDir(async (dir) => {
		await writeFile(join(dir, "crust-shim-windows-x64.exp"), "x");
		expect(await selectNativeAsset(dir, "bun-windows-arm64")).toEqual({ skipped: true });
		await expect(selectNativeAsset(dir, "bun-darwin-arm64")).rejects.toThrow("expected a shim");
		await expect(selectNativeAsset(dir, "bun-linux-x64")).rejects.toThrow("expected a shim");
	});
});

test("a foreign contract name and two shims are both failures", async () => {
	await withDir(async (dir) => {
		await writeFile(join(dir, "crust-shim-windows-arm64.dll"), "x");
		await expect(selectNativeAsset(dir, "bun-windows-x64")).rejects.toThrow(
			"is not bun-windows-x64's contract name crust-shim-windows-x64.dll",
		);
		await writeFile(join(dir, "crust-shim-windows-x64.dll"), "x");
		await expect(selectNativeAsset(dir, "bun-windows-x64")).rejects.toThrow(
			"expected at most one shim",
		);
	});
});

test("a missing directory is the same zero-shim case", async () => {
	const dir = join(tmpdir(), `crust-native-asset-absent-${process.pid}`);
	expect(await selectNativeAsset(dir, "bun-windows-x64")).toEqual({ skipped: true });
	await expect(selectNativeAsset(dir, "bun-linux-arm64")).rejects.toThrow("expected a shim");
});
