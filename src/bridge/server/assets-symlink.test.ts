/**
 * Finding 17: the dev asset route is token-free, so a symlink under `public/` that points at a
 * sibling directory turns a lexical prefix check into an arbitrary local file read. The canonical
 * path — not the requested spelling — is what must stay inside the asset root.
 */

import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { isCrustError } from "../errors.ts";
import { assetBody } from "./assets.ts";

const dirs: string[] = [];

afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tree() {
	const dir = mkdtempSync(join(tmpdir(), "crust-asset-symlink-"));
	dirs.push(dir);
	const root = join(dir, "public");
	const outside = join(dir, "outside");
	mkdirSync(root);
	mkdirSync(outside);
	writeFileSync(join(outside, "secret.txt"), "SECRET", "utf8");
	writeFileSync(join(root, "plain.txt"), "PLAIN", "utf8");
	return { root, outside };
}

const options = (root: string) => ({ handlers: [], root });

async function refused(root: string, path: string): Promise<void> {
	const error = await assetBody(path, options(root)).catch((cause: unknown) => cause);
	expect(isCrustError(error)).toBe(true);
	expect(error).toMatchObject({ code: "bad-request", status: 400 });
}

test("a symlinked leaf whose real path leaves the root is refused", async () => {
	const { root, outside } = tree();
	symlinkSync(join(outside, "secret.txt"), join(root, "link.txt"));
	expect(await assetBody("/plain.txt", options(root))).not.toBeNull();
	await refused(root, "/link.txt");
});

test("a symlinked ancestor directory cannot smuggle a file past the root", async () => {
	const { root, outside } = tree();
	symlinkSync(outside, join(root, "bridge"));
	await refused(root, "/bridge/secret.txt");
});
