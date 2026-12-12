/**
 * The generated runner entry against the real client, with no test run behind
 * it: connecting must fail with the named not-a-test-run refusal, before the
 * user's file begins, so the author never sees a TypeError about `drive`.
 * This spawns Bun on a temp script only — no app, no window, no screen.
 */
import { describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { testRunnerEntrySource } from "./runner-entry.ts";

const CLIENT = join(import.meta.dir, "..", "..", "test", "index.ts");

describe("test runner entry", () => {
	test("the entry connects first, defines drive and capture on globalThis, then imports the user file", () => {
		const source = testRunnerEntrySource(CLIENT, "/some/project/test.ts");
		expect(source).toContain("await connectTestApp()");
		expect(source).toContain("globals.drive = app.drive;");
		expect(source).toContain("globals.capture = app.capture;");
		expect(source.indexOf("connectTestApp")).toBeLessThan(source.indexOf("await import("));
	});

	test("a Windows absolute path becomes a file:// URL, never a bare specifier", () => {
		const source = testRunnerEntrySource("C:\\proj\\client.ts", "C:\\proj\\test.ts");
		expect(source).toContain('import { connectTestApp } from "file:///C:/proj/client.ts"');
		expect(source).toContain('await import("file:///C:/proj/test.ts")');
		expect(source).not.toContain('"C:\\\\proj');
	});

	test("a POSIX path is a file:// URL too", () => {
		expect(testRunnerEntrySource("/a b/c.ts", "/p/test.ts")).toContain(
			'from "file:///a%20b/c.ts"',
		);
	});

	test("a failed connection fails the child with the named not-a-test-run error, not a drive TypeError", async () => {
		const root = await mkdtemp(join(tmpdir(), "crust-test-runner-"));
		try {
			const userFile = join(root, "test.ts");
			await writeFile(userFile, "await drive.click('#answer');\n", "utf8");
			const runner = join(root, "runner.ts");
			await writeFile(runner, testRunnerEntrySource(CLIENT, userFile), "utf8");
			const env = { ...process.env };
			delete env.CRUST_TEST;
			delete env.CRUST_DEV_FILE;
			delete env.CRUST_BRIDGE_URL;
			delete env.CRUST_BRIDGE_TOKEN;
			const child = Bun.spawn({
				cmd: [process.execPath, runner],
				cwd: root,
				stdout: "pipe",
				stderr: "pipe",
				env,
			});
			const [out, err, code] = await Promise.all([
				new Response(child.stdout).text(),
				new Response(child.stderr).text(),
				child.exited,
			]);
			const all = `${out}\n${err}`;
			expect(code).not.toBe(0);
			expect(all).toContain("was not started by the test command");
			expect(all).not.toContain("drive is not defined");
			expect(all).not.toContain("TypeError");
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});
