/** The declared-name validator follows symlinks before it accepts a path, at config time and at runtime. */
import { describe, expect, test } from "bun:test";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { resolveSidecar } from "./sidecar-locate.ts";

describe("resolveSidecar", () => {
	test("a symlink pointing outside the project is not a declared sidecar", async () => {
		const project = await mkdtemp(join(tmpdir(), "crust-sidecar-locate-in-"));
		const outside = await mkdtemp(join(tmpdir(), "crust-sidecar-locate-out-"));
		try {
			await writeFile(join(outside, "secret"), "outside");
			await symlink(join(outside, "secret"), join(project, "link"));
			expect(resolveSidecar(project, "link")).toBeUndefined();
		} finally {
			await rm(project, { recursive: true, force: true });
			await rm(outside, { recursive: true, force: true });
		}
	});

	test("a symlink pointing inside the project still resolves", async () => {
		const project = await mkdtemp(join(tmpdir(), "crust-sidecar-locate-"));
		try {
			await writeFile(join(project, "real"), "inside");
			await symlink(join(project, "real"), join(project, "link"));
			const resolved = resolveSidecar(project, "link");
			expect(resolved).toBe(join(project, "link"));
		} finally {
			await rm(project, { recursive: true, force: true });
		}
	});
});
