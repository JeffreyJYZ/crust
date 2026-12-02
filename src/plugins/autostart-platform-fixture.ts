/**
 * The per-OS plumbing `crust:autostart`'s platform suite uses: its own scratch home, its typed call,
 * and an executable to point `Exec` at. The macOS bundle builder lives in `autostart-fixture.ts`;
 * this file adds the plain-file executable the Linux and Windows proofs need.
 */

import { mkdir, mkdtemp, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export async function scratch(): Promise<string> {
	return await mkdtemp(join(tmpdir(), "crust-autostart-os-"));
}

/** An executable to point `Exec` at; a plain file is enough, `enable` only checks it exists. */
export async function executable(home: string, name = "app"): Promise<string> {
	const path = join(home, "bin", name);
	await mkdir(join(home, "bin"), { recursive: true });
	await writeFile(path, "#!/bin/sh\n", { mode: 0o755 });
	return path;
}

export async function present(path: string): Promise<boolean> {
	return await stat(path).then(
		() => true,
		() => false,
	);
}
