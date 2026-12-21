/**
 * Static pin for the e2e harness focus restore. The real proof launches a GUI app and
 * must not run in a unit test, so this reads the source and checks the verified restore
 * call plus its activated flag. Fullscreen activated behaviour is covered by
 * `scripts/harness/focus-restore.test.ts` with a fake runner.
 */
import { expect, test } from "bun:test";

const read = (path: string): Promise<string> =>
	Bun.file(new URL(path, import.meta.url)).text();

test("e2e uses the verified restore path with activation", async () => {
	const source = await read("./e2e.ts");
	expect(source).toContain('from "./harness/focus.ts"');
	expect(source).toContain("restoreFocusVerified");
	expect(source).toMatch(/restoreFocusVerified\(frontmost,\s*\{\s*activated:\s*true\s*\}\)/);
	expect(source).toContain('name=${result.actual ?? "unknown"}');
});

test("e2e keeps restore in a finally that survives throws", async () => {
	const source = await read("./e2e.ts");
	expect(source).toMatch(/} finally \{[\s\S]*restoreFocusVerified\(frontmost/);
});