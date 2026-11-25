/** The predictable-name attack: a pre-created C file must never become the one `cc()` compiles. */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
	chmodSync,
	lstatSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { privateSourcePath } from "./private-source";

let scratch: string;
let previous: string | undefined;

beforeEach(() => {
	previous = process.env.TMPDIR;
	scratch = mkdtempSync(join(tmpdir(), "crust-private-src-"));
	process.env.TMPDIR = scratch;
});

afterEach(() => {
	if (previous === undefined) delete process.env.TMPDIR;
	else process.env.TMPDIR = previous;
	rmSync(scratch, { recursive: true, force: true });
});

const directory = () => join(scratch, `crust-src-${process.getuid?.() ?? ""}`);

describe("privateSourcePath", () => {
	test("owns a 0700 directory and a 0600 file, and reuses identical bytes", () => {
		const path = privateSourcePath("probe.c", "int a;\n");
		expect(path.startsWith(scratch)).toBe(true);
		expect(lstatSync(directory()).mode & 0o777).toBe(0o700);
		expect(lstatSync(path).mode & 0o777).toBe(0o600);
		expect(readFileSync(path, "utf8")).toBe("int a;\n");
		expect(privateSourcePath("probe.c", "int a;\n")).toBe(path);
	});

	test("refuses a pre-created symlink instead of following it", () => {
		privateSourcePath("seed.c", "int seed;\n");
		symlinkSync("/etc/hosts", join(directory(), "linked.c"));
		expect(() => privateSourcePath("linked.c", "int b;\n")).toThrow(/not a regular file/);
	});

	test("refuses a pre-created file with loose permissions or foreign bytes", () => {
		const path = privateSourcePath("loose.c", "int b;\n");
		chmodSync(path, 0o644);
		expect(() => privateSourcePath("loose.c", "int b;\n")).toThrow(/group\/world accessible/);

		chmodSync(path, 0o600);
		writeFileSync(path, "int evil;\n");
		expect(() => privateSourcePath("loose.c", "int b;\n")).toThrow(/does not match/);
	});
});
