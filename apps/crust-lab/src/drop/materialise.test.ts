import { describe, expect, test } from "bun:test";
import { materialise } from "./materialise";

describe("materialise", () => {
	test("writes files", async () => {
		const calls: string[] = [];
		const fs = {
			mkdir: async (p: string) => { calls.push(`mkdir ${p}`); },
			write: async (p: string) => { calls.push(`write ${p}`); },
		};
		await materialise([{ relPath: "a.txt", bytes: new Uint8Array([1]) }], "/work/source", fs);
		expect(calls).toContain("write /work/source/a.txt");
	});
	test("refuses ..", async () => {
		const fs = { mkdir: async () => {}, write: async () => {} };
		await expect(materialise([{ relPath: "../x", bytes: new Uint8Array() }], "/work/source", fs)).rejects.toThrow();
	});
	test("refuses leading slash", async () => {
		const fs = { mkdir: async () => {}, write: async () => {} };
		await expect(materialise([{ relPath: "/x", bytes: new Uint8Array() }], "/work/source", fs)).rejects.toThrow();
	});
	test("refuses backslash", async () => {
		const fs = { mkdir: async () => {}, write: async () => {} };
		await expect(materialise([{ relPath: "a\\b", bytes: new Uint8Array() }], "/work/source", fs)).rejects.toThrow();
	});
	test("refuses drive prefix", async () => {
		const fs = { mkdir: async () => {}, write: async () => {} };
		await expect(materialise([{ relPath: "C:foo", bytes: new Uint8Array() }], "/work/source", fs)).rejects.toThrow();
	});
});