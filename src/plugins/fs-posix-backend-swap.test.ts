/**
 * Swap proofs for the POSIX backend: once a root fd is verified, renaming the path and leaving a
 * symlink behind cannot redirect a later syscall. Private temp trees only, removed in `finally`.
 */
import { describe, expect, test } from "bun:test";
import {
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	renameSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { posixFsBackend } from "./fs-posix-backend.ts";

const posix = test.skipIf(process.platform === "win32");

function layout() {
	const base = mkdtempSync(join(tmpdir(), "crust-fs-posix-swap-"));
	const root = join(base, "root");
	const outside = join(base, "outside");
	mkdirSync(root);
	mkdirSync(outside);
	return { base, root, outside };
}

describe("POSIX fs backend under a path swap", () => {
	posix("rename uses both verified fds and survives a swapped root path", async () => {
		const { base, root, outside } = layout();
		const fd = await posixFsBackend.openRoot(root);
		try {
			const file = await posixFsBackend.openFile(fd, "from.txt", {
				create: true,
				exclusive: true,
			});
			await posixFsBackend.write(file, Buffer.from("data"));
			await posixFsBackend.close(file);
			await posixFsBackend.rename(fd, "from.txt", fd, "to.txt");
			expect(readFileSync(join(root, "to.txt"), "utf8")).toBe("data");

			writeFileSync(join(outside, "victim.txt"), "SECRET");
			renameSync(root, join(base, "root.real"));
			symlinkSync(outside, root);
			await expect(posixFsBackend.openRoot(root)).rejects.toMatchObject({
				kind: "outside-scope",
			});
			const shifted = await posixFsBackend.openFile(fd, "after.txt", {
				create: true,
				exclusive: true,
			});
			await posixFsBackend.close(shifted);
			expect(readFileSync(join(base, "root.real", "after.txt"), "utf8")).toBe("");
			expect(readFileSync(join(outside, "victim.txt"), "utf8")).toBe("SECRET");
			expect(() => lstatSync(join(outside, "after.txt"))).toThrow();
		} finally {
			await posixFsBackend.close(fd);
			rmSync(base, { recursive: true, force: true });
		}
	});

	posix("stale parent identity is refused and its fd is closed", async () => {
		const { base, root } = layout();
		const fd = await posixFsBackend.openRoot(root);
		try {
			await posixFsBackend.mkdir(fd, "sub");
			const before = statSync(join(root, "sub"));
			const openFds = readdirSync("/dev/fd").length;
			await expect(
				posixFsBackend.openDir(fd, "sub", { dev: before.dev + 1, ino: before.ino }),
			).rejects.toMatchObject({ kind: "outside-scope" });
			expect(readdirSync("/dev/fd").length).toBe(openFds);
		} finally {
			await posixFsBackend.close(fd);
			rmSync(base, { recursive: true, force: true });
		}
	});

	posix("repeated open and close leaves no descriptor behind", async () => {
		const { base, root } = layout();
		const before = readdirSync("/dev/fd").length;
		try {
			for (let i = 0; i < 20; i++) {
				const fd = await posixFsBackend.openRoot(root);
				await posixFsBackend.close(fd);
			}
			expect(readdirSync("/dev/fd").length).toBe(before);
		} finally {
			rmSync(base, { recursive: true, force: true });
		}
	});

	posix("a symlink component is refused without touching its target", async () => {
		const { base, root, outside } = layout();
		const fd = await posixFsBackend.openRoot(root);
		try {
			writeFileSync(join(outside, "victim.txt"), "SECRET");
			symlinkSync(outside, join(root, "alias"));
			await expect(posixFsBackend.openDir(fd, "alias")).rejects.toMatchObject({
				kind: "outside-scope",
			});
			await expect(
				posixFsBackend.openFile(fd, "alias", { create: false, exclusive: false }),
			).rejects.toMatchObject({ kind: "outside-scope" });
			expect(readFileSync(join(outside, "victim.txt"), "utf8")).toBe("SECRET");
		} finally {
			await posixFsBackend.close(fd);
			rmSync(base, { recursive: true, force: true });
		}
	});
});
