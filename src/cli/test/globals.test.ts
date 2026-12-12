/**
 * The injected globals, proved with a real Bun child and a fake client: the
 * generated runner entry connects first, defines `drive` and `capture` on the
 * child's global scope, then imports the user's file. The connection is faked,
 * the child mechanics are real — so "no import" and "explicit import" are both
 * tested without a window, an app or a bridge.
 */
import { describe, expect, test } from "bun:test";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { runTestCommand } from "./command.ts";
import { FAKE_CLIENT, fakeProject, runDirOf } from "./fake-deps.ts";

const NO_IMPORT_BODY = [
	"const clicked = await drive.click('#answer');",
	"const shot = await capture('main');",
	"await capture.waitForText('#answer', 'hello crust');",
	"if (!clicked.clicked || shot.label !== 'main') process.exit(3);",
	"process.exit(7);",
	"",
].join("\n");

const EXPLICIT_IMPORT_BODY = [
	"import { connectTestApp } from 'crust/test';",
	"const app = await connectTestApp();",
	"const clicked = await app.drive.click('#answer');",
	"if (!clicked.clicked) process.exit(4);",
	"",
].join("\n");

describe("injected drive and capture", () => {
	test("a test file that uses drive/capture with no import runs and its exit code is the verdict", async () => {
		const { root, deps } = await fakeProject({
			realTestChild: true,
			testBody: NO_IMPORT_BODY,
			clientPath: (dir) => join(dir, "fake-client.ts"),
		});
		try {
			await writeFile(join(root, "fake-client.ts"), FAKE_CLIENT, "utf8");
			// 7 is the file's own verdict: the globals worked, or this would be 3 or a ReferenceError's 1.
			expect(await runTestCommand({ dir: root }, deps)).toBe(7);
			const runner = await readFile(join(await runDirOf(root), "runner.ts"), "utf8");
			expect(runner).toContain("globals.drive = app.drive;");
			expect(runner).toContain("globals.capture = app.capture;");
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	test("a test file that imports from crust/test explicitly also runs", async () => {
		const { root, deps } = await fakeProject({
			realTestChild: true,
			testBody: EXPLICIT_IMPORT_BODY,
			clientPath: (dir) => join(dir, "node_modules", "crust", "fake.ts"),
		});
		try {
			const pkg = join(root, "node_modules", "crust");
			await mkdir(pkg, { recursive: true });
			await writeFile(join(pkg, "fake.ts"), FAKE_CLIENT, "utf8");
			await writeFile(
				join(pkg, "package.json"),
				JSON.stringify({
					name: "crust",
					exports: { ".": "./fake.ts", "./test": "./fake.ts" },
				}),
				"utf8",
			);
			expect(await runTestCommand({ dir: root }, deps)).toBe(0);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});
