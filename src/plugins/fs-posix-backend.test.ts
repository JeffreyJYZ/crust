/**
 * Real descriptor-relative POSIX tests: no mocks. Every tree is private and removed in `finally`.
 * Linux struct offsets and flag values are asserted against node before any syscall relies on them.
 */
import { describe, expect, test } from "bun:test";
import {
	constants as fsConstants,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { posixFsBackend } from "./fs-posix-backend.ts";
import { flags } from "./fs-posix-ffi.ts";
import type { FsHandle } from "./fs-mutate-types.ts";

const posix = test.skipIf(process.platform === "win32");

function layout() {
	const base = mkdtempSync(join(tmpdir(), "crust-fs-posix-"));
	const root = join(base, "root");
	const outside = join(base, "outside");
	mkdirSync(root);
	mkdirSync(outside);
	return { base, root, outside };
}

async function removeTree(parent: FsHandle, name: string, recursive: boolean): Promise<void> {
	if (!recursive || (await posixFsBackend.isLink(parent, name))) {
		await posixFsBackend.unlink(parent, name, false);
		return;
	}
	const dir = await posixFsBackend.openDir(parent, name);
	try {
		for (const child of await posixFsBackend.children(dir)) {
			if (child.directory) await removeTree(dir, child.name, true);
			else await posixFsBackend.unlink(dir, child.name, false);
		}
	} finally {
		await posixFsBackend.close(dir);
	}
	await posixFsBackend.unlink(parent, name, true);
}

describe("POSIX fs backend", () => {
	posix("flag and layout tables match the running libc", () => {
		expect(flags.O_RDONLY).toBe(fsConstants.O_RDONLY);
		expect(flags.O_WRONLY).toBe(fsConstants.O_WRONLY);
		expect(flags.O_DIRECTORY).toBe(fsConstants.O_DIRECTORY);
		expect(flags.O_NOFOLLOW).toBe(fsConstants.O_NOFOLLOW);
		expect(flags.O_CREAT).toBe(fsConstants.O_CREAT);
		expect(flags.O_EXCL).toBe(fsConstants.O_EXCL);
		expect(flags.O_TRUNC).toBe(fsConstants.O_TRUNC);
		expect(flags.O_NONBLOCK).toBe(fsConstants.O_NONBLOCK);
		expect(flags.statDevSigned).toBe(process.platform === "darwin");
		expect(flags.direntNameOffset).toBe(process.platform === "darwin" ? 21 : 19);
	});

	posix("root fd identity equals node stat", async () => {
		const { base, root } = layout();
		const fd = await posixFsBackend.openRoot(root);
		try {
			const identity = await posixFsBackend.identity(fd);
			const info = statSync(root);
			expect(identity.dev).toBe(info.dev);
			expect(identity.ino).toBe(info.ino);
		} finally {
			await posixFsBackend.close(fd);
			rmSync(base, { recursive: true, force: true });
		}
	});

	posix("exclusive create is writable and refuses a repeat", async () => {
		const { base, root } = layout();
		const fd = await posixFsBackend.openRoot(root);
		try {
			const file = await posixFsBackend.openFile(fd, "a.txt", {
				create: true,
				exclusive: true,
			});
			try {
				const identity = await posixFsBackend.identity(file);
				expect(identity.ino).toBe(statSync(join(root, "a.txt")).ino);
				// fchmod bypasses umask, so the backend must apply it explicitly.
				expect(lstatSync(join(root, "a.txt")).mode & 0o777).toBe(0o666 & ~process.umask());
				expect(await posixFsBackend.write(file, Buffer.from("hi"))).toBe(2);
			} finally {
				await posixFsBackend.close(file);
			}
			expect(readFileSync(join(root, "a.txt"), "utf8")).toBe("hi");
			await expect(
				posixFsBackend.openFile(fd, "a.txt", { create: true, exclusive: true }),
			).rejects.toMatchObject({ kind: "outside-scope" });
		} finally {
			await posixFsBackend.close(fd);
			rmSync(base, { recursive: true, force: true });
		}
	});

	posix("verify then truncate then write replaces the old bytes", async () => {
		const { base, root } = layout();
		const file = join(root, "a.txt");
		writeFileSync(file, "old content");
		const fd = await posixFsBackend.openRoot(root);
		try {
			const handle = await posixFsBackend.openFile(fd, "a.txt", {
				create: false,
				exclusive: false,
			});
			try {
				const identity = await posixFsBackend.identity(handle);
				expect(identity.ino).toBe(statSync(file).ino);
				await posixFsBackend.truncate(handle);
				expect(await posixFsBackend.write(handle, Buffer.from("hi"))).toBe(2);
			} finally {
				await posixFsBackend.close(handle);
			}
			expect(readFileSync(file, "utf8")).toBe("hi");
		} finally {
			await posixFsBackend.close(fd);
			rmSync(base, { recursive: true, force: true });
		}
	});

	posix("children reports kinds from a verified directory fd", async () => {
		const { base, root, outside } = layout();
		const fd = await posixFsBackend.openRoot(root);
		try {
			await posixFsBackend.mkdir(fd, "sub");
			const sub = await posixFsBackend.openDir(fd, "sub");
			try {
				const expected = await posixFsBackend.identity(sub);
				const again = await posixFsBackend.openDir(fd, "sub", expected);
				await posixFsBackend.close(again);
				const file = await posixFsBackend.openFile(sub, "a.txt", {
					create: true,
					exclusive: true,
				});
				await posixFsBackend.close(file);
			} finally {
				await posixFsBackend.close(sub);
			}
			writeFileSync(join(outside, "victim.txt"), "SECRET");
			symlinkSync(join(outside, "victim.txt"), join(root, "alias"));
			const top = await posixFsBackend.children(fd);
			expect(top.map((entry) => entry.name).sort()).toEqual(["alias", "sub"]);
			expect(top.find((entry) => entry.name === "sub")?.directory).toBe(true);
			expect(top.find((entry) => entry.name === "alias")?.link).toBe(true);
			expect(await posixFsBackend.isLink(fd, "alias")).toBe(true);
			expect(await posixFsBackend.isLink(fd, "sub")).toBe(false);
		} finally {
			await posixFsBackend.close(fd);
			rmSync(base, { recursive: true, force: true });
		}
	});

	posix("recursive remove never follows a symlink child", async () => {
		const { base, root, outside } = layout();
		const fd = await posixFsBackend.openRoot(root);
		try {
			await posixFsBackend.mkdir(fd, "sub");
			const sub = await posixFsBackend.openDir(fd, "sub");
			try {
				const file = await posixFsBackend.openFile(sub, "deep.txt", {
					create: true,
					exclusive: true,
				});
				await posixFsBackend.close(file);
			} finally {
				await posixFsBackend.close(sub);
			}
			writeFileSync(join(outside, "victim.txt"), "SECRET");
			symlinkSync(join(outside, "victim.txt"), join(root, "sub", "alias"));
			await removeTree(fd, "sub", true);
			expect(readFileSync(join(outside, "victim.txt"), "utf8")).toBe("SECRET");
			expect(() => lstatSync(join(root, "sub"))).toThrow();
		} finally {
			await posixFsBackend.close(fd);
			rmSync(base, { recursive: true, force: true });
		}
	});
});
