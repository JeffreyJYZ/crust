import { describe, expect, test } from "bun:test";
import { runStatic } from "./static";
import type { FsPort } from "../drop/materialise";
import type { ShellPort } from "./types";

describe("runStatic sequence", () => {
	test("calls crust init, bun install, crust doctor, crust build in order", async () => {
		const calls: string[] = [];
		const fs: FsPort = {
			mkdir: async () => {},
			write: async () => {},
			remove: async () => {},
		};
		const shell: ShellPort = {
			run: async (program, args, cwd) => {
				calls.push(`${program} ${args.join(" ")} @${cwd}`);
				return { exitCode: 0, signal: null, stdout: "", stderr: "" };
			},
			kill: async () => {},
		};
		const files = [{ relPath: "index.html", bytes: new Uint8Array() }];
		await runStatic({ work: "/w", out: "/o", files, ports: { fs, shell }, packageJsonText: JSON.stringify({ name: "demo", version: "1.2.3" }) });
		expect(calls[0]).toContain("crust init");
		expect(calls.some((c) => c.startsWith("bun install"))).toBe(true);
		expect(calls.some((c) => c.startsWith("crust doctor"))).toBe(true);
		expect(calls.some((c) => c.startsWith("crust build"))).toBe(true);
		const initIdx = calls.findIndex((c) => c.startsWith("crust init"));
		const installIdx = calls.findIndex((c) => c.startsWith("bun install"));
		const doctorIdx = calls.findIndex((c) => c.startsWith("crust doctor"));
		const buildIdx = calls.findIndex((c) => c.startsWith("crust build"));
		expect(initIdx).toBeLessThan(installIdx);
		expect(installIdx).toBeLessThan(doctorIdx);
		expect(doctorIdx).toBeLessThan(buildIdx);
	});
	test("no-index reports warning", async () => {
		const steps: { step: string; detail: string }[] = [];
		const fs: FsPort = { mkdir: async () => {}, write: async () => {}, remove: async () => {} };
		const shell: ShellPort = {
			run: async () => ({ exitCode: 0, signal: null, stdout: "", stderr: "" }),
			kill: async () => {},
		};
		await runStatic({ work: "/w", out: "/o", files: [{ relPath: "foo.txt", bytes: new Uint8Array() }], ports: { fs, shell }, onStep: (r) => steps.push(r) });
		expect(steps.some((s) => s.detail.includes("no window"))).toBe(true);
	});
});