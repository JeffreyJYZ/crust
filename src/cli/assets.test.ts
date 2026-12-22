import { describe, expect, test } from "bun:test";

import { isEmbedded, listAssets, readAsset } from "@/cli/assets";

describe("listAssets", () => {
	test("lists a template from disk with forward-slash relative paths", async () => {
		const assets = await listAssets("templates/next");
		const names = assets.map((asset) => asset.relative);
		expect(names).toEqual([
			".github/workflows/release.yml",
			"app/about/page.tsx",
			"app/globals.css",
			"app/layout.tsx",
			"app/page.tsx",
			"crust.config.ts",
			"gitignore",
			"main.ts",
			"next.config.mjs",
			"package.json",
			"tsconfig.json",
		]);
	});

	test("returns bytes that are the file on disk", async () => {
		const assets = await listAssets("templates/default");
		const main = assets.find((asset) => asset.relative === "main.ts");
		expect(main).toBeDefined();
		const bytes = await main?.bytes();
		expect(new TextDecoder().decode(bytes).length).toBeGreaterThan(0);
	});

	test("rejects for a directory that is neither on disk nor embedded", async () => {
		await expect(listAssets("templates/does-not-exist")).rejects.toThrow();
	});
});

describe("readAsset", () => {
	test("reads one file by its crust-root-relative path", async () => {
		const bytes = await readAsset("templates/react/index.html");
		expect(bytes).toBeDefined();
		expect(new TextDecoder().decode(bytes)).toContain('<div id="root"');
	});

	test("returns undefined instead of throwing when nothing has it", async () => {
		expect(await readAsset("templates/nope/nothing.ts")).toBeUndefined();
	});
});

describe("isEmbedded", () => {
	test("matches an embedded name, falls back to a unique basename, and refuses ambiguity", () => {
		// A test process has no embedded files, so asserting `false` only proved the fixture.
		// Stub the same field the compiled executable uses to exercise the real lookup.
		const bun = Bun as unknown as { embeddedFiles: Blob[] };
		const original = bun.embeddedFiles;
		const named = (name: string): Blob => Object.assign(new Blob(["x"]), { name });
		try {
			bun.embeddedFiles = [named("templates/react/main.ts")];
			expect(isEmbedded("templates/react/main.ts")).toBe(true);
			expect(isEmbedded("other/main.ts")).toBe(true);
			expect(isEmbedded("templates/react/absent.ts")).toBe(false);

			bun.embeddedFiles = [
				named("templates/react/main.ts"),
				named("templates/default/main.ts"),
			];
			expect(isEmbedded("main.ts")).toBe(false);
		} finally {
			bun.embeddedFiles = original;
		}
	});
});
