import { describe, expect, test } from "bun:test";
import { runElectron } from "./electron";
import type { FsPort } from "../drop/materialise";
import type { ShellPort } from "./types";

describe("runElectron", () => {
	test("parses JSON on exit 0", async () => {
		const fs: FsPort = { mkdir: async () => {}, write: async () => {}, remove: async () => {} };
		const shell: ShellPort = {
			run: async () => ({ exitCode: 0, signal: null, stdout: JSON.stringify({ counts: { a: 1 }, findings: [] }), stderr: "" }),
			kill: async () => {},
		};
		const r = await runElectron({ work: "/w", files: [], ports: { fs, shell } });
		expect(r.counts.a).toBe(1);
	});
	test("throws on non-zero exit", async () => {
		const fs: FsPort = { mkdir: async () => {}, write: async () => {}, remove: async () => {} };
		const shell: ShellPort = {
			run: async () => ({ exitCode: 1, signal: null, stdout: "", stderr: "boom" }),
			kill: async () => {},
		};
		await expect(runElectron({ work: "/w", files: [], ports: { fs, shell } })).rejects.toThrow();
	});
});