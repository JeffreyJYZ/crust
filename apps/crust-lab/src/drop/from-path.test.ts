import { describe, expect, test } from "bun:test";
import { readPathTree, type PathPort } from "./from-path";

const tree: Record<string, { name: string; directory: boolean }[]> = {
	"/p": [
		{ name: "index.html", directory: false },
		{ name: "src", directory: true },
		{ name: "node_modules", directory: true },
	],
	"/p/src": [{ name: "app.js", directory: false }],
	"/p/node_modules": [{ name: "dep.js", directory: false }],
};

const contents: Record<string, string> = {
	"/p/index.html": "<!doctype html>",
	"/p/src/app.js": "console.log(1)",
	"/p/node_modules/dep.js": "nope",
};

function fakePort(seen: string[] = []): PathPort {
	return {
		list: async (path) => {
			seen.push(`list ${path}`);
			return tree[path] ?? [];
		},
		read: async (path) => {
			seen.push(`read ${path}`);
			return new TextEncoder().encode(contents[path] ?? "");
		},
	};
}

describe("readPathTree", () => {
	test("walks a directory into DropFiles, skipping the skip list", async () => {
		const seen: string[] = [];
		const result = await readPathTree("/p", fakePort(seen));
		expect(result.files.map((f) => f.relPath).sort()).toEqual(["index.html", "src/app.js"]);
		expect(result.skipped).toEqual([{ path: "node_modules", reason: "skipped directory" }]);
		expect(result.fileCount).toBe(2);
		const bytes = new TextEncoder().encode(contents["/p/index.html"]).byteLength +
			new TextEncoder().encode(contents["/p/src/app.js"]).byteLength;
		expect(result.byteCount).toBe(bytes);
		expect(seen).toContain("read /p/index.html");
		expect(seen).not.toContain("read /p/node_modules/dep.js");
	});

	test("keeps the relative path of nested files", async () => {
		const result = await readPathTree("/p", fakePort());
		const nested = result.files.find((f) => f.relPath === "src/app.js");
		expect(new TextDecoder().decode(nested?.bytes)).toBe("console.log(1)");
	});
});
