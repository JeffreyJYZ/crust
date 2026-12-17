/**
 * The Windows half of the swap proof, run on `windows-latest` only. A parent directory approved by
 * identity is swapped for a junction to an outside directory before the syscall. A path-based
 * backend would write into the outside tree; the handle-relative backend must refuse the swap and
 * keep writing to the handle it already verified. Nothing here runs on macOS, where the C is only a
 * source claim in `fs-shim-source.test.ts`.
 */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWindowsBackend } from "./fs-mutate.ts";

function junction(link: string, target: string): void {
	const result = Bun.spawnSync({
		cmd: ["cmd", "/c", "mklink", "/J", link, target],
		stdout: "pipe",
		stderr: "pipe",
	});
	if (result.exitCode !== 0)
		throw new Error(`mklink /J failed: ${new TextDecoder().decode(result.stderr)}`);
}

function unjunction(link: string): void {
	Bun.spawnSync({ cmd: ["cmd", "/c", "rmdir", link], stdout: "pipe", stderr: "pipe" });
}

describe.skipIf(process.platform !== "win32")("handle-relative Windows fs", () => {
	test("a parent swapped for a junction cannot redirect a verified handle", async () => {
		const root = mkdtempSync(join(tmpdir(), "crust-fs-win-"));
		const scope = join(root, "scope");
		const parent = join(scope, "parent");
		const outside = join(root, "outside");
		const opened: number[] = [];
		mkdirSync(parent, { recursive: true });
		mkdirSync(outside);
		writeFileSync(join(parent, "victim.txt"), "INSIDE");
		writeFileSync(join(outside, "victim.txt"), "OUTSIDE");
		const backend = createWindowsBackend();
		try {
			const rootHandle = await backend.openRoot(scope);
			opened.push(rootHandle);
			const parentHandle = await backend.openDir(rootHandle, "parent");
			opened.push(parentHandle);
			const approved = await backend.identity(parentHandle);
			renameSync(parent, join(scope, "parent-real"));
			junction(parent, outside);
			await expect(backend.openDir(rootHandle, "parent", approved)).rejects.toMatchObject({
				kind: "outside-scope",
			});
			// The handle opened before the swap still addresses the approved directory.
			const file = await backend.openFile(parentHandle, "victim.txt", {
				create: false,
				exclusive: false,
			});
			opened.push(file);
			// `write` is a raw NtWriteFile on the verified handle. The core truncates after identity
			// verification and before the write (`fs-write.ts`), so the proof must do the same order
			// to expect exact bytes; without it a 2-byte write leaves the old 4-byte tail.
			await backend.truncate(file);
			expect(await backend.write(file, new TextEncoder().encode("OK"))).toBe(2);
			expect(readFileSync(join(scope, "parent-real", "victim.txt"), "utf8")).toBe("OK");
			expect(readFileSync(join(outside, "victim.txt"), "utf8")).toBe("OUTSIDE");
		} finally {
			for (const handle of opened.reverse()) await backend.close(handle).catch(() => {});
			unjunction(parent);
			rmSync(root, { recursive: true, force: true });
		}
	});
});
