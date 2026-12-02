/**
 * Finding D: moving `scope.json` into a per-app root abandoned every grant persisted under the old
 * shared `…/crust/scope.json`. A user who had accepted `fs.scopeAllow` once lost that grant on upgrade
 * with no message — unlike the vault, which at least said why it was empty.
 *
 * These tests drive the real store through the legacy path, so the migration has to work on files
 * rather than on a mocked read.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createFsPlugin } from "@/plugins/fs";
import { SCOPE_MIGRATED, legacyStorePath } from "@/plugins/fs-scope-legacy";
import { SCOPE_FILE } from "@/plugins/fs-scope-store";

type Plugin = ReturnType<typeof createFsPlugin>;

const temps: string[] = [];
const savedHome = process.env.HOME;

/** A scratch tree with a per-app root, an allowed directory, and one file in it. */
async function scratch(): Promise<{ root: string; allowed: string }> {
	const home = await realpath(await mkdtemp(join(tmpdir(), "crust-scope-home-")));
	temps.push(home);
	process.env.HOME = home;
	const allowed = await realpath(await mkdtemp(join(tmpdir(), "crust-scope-allowed-")));
	temps.push(allowed);
	await writeFile(join(allowed, "kept.md"), "kept", "utf8");
	return { root: join(home, "per-app"), allowed };
}

async function call<T>(plugin: Plugin, name: string, args?: unknown): Promise<T> {
	const handler = (plugin.commands as Record<string, (input: unknown) => Promise<unknown>>)[name];
	if (handler === undefined) throw new Error(`no command ${name}`);
	return (await handler(args)) as T;
}

/** The shared store as the previous build left it: one accepted grant. */
async function seedLegacy(allowed: string): Promise<string> {
	const legacy = legacyStorePath();
	await mkdir(join(legacy, ".."), { recursive: true });
	await writeFile(legacy, `${JSON.stringify([allowed], null, "\t")}\n`);
	return legacy;
}

afterEach(async () => {
	if (savedHome === undefined) delete process.env.HOME;
	else process.env.HOME = savedHome;
	for (const dir of temps.splice(0)) await rm(dir, { recursive: true, force: true });
});

describe("persisted grants survive the per-app move", () => {
	test("a first read copies the shared grants across and leaves a marker", async () => {
		const { root, allowed } = await scratch();
		await seedLegacy(allowed);
		const plugin = createFsPlugin({ root });
		expect((await call<{ paths: string[] }>(plugin, "scopeList")).paths).toContain(allowed);
		expect(JSON.parse(await readFile(join(root, SCOPE_FILE), "utf8"))).toEqual([allowed]);
		expect((await stat(join(root, SCOPE_MIGRATED))).isFile()).toBe(true);
	});

	test("the grant is usable, not merely listed", async () => {
		const { root, allowed } = await scratch();
		await seedLegacy(allowed);
		const plugin = createFsPlugin({ root });
		expect(await call<string>(plugin, "readTextFile", { path: join(allowed, "kept.md") })).toBe(
			"kept",
		);
	});

	test("a revoke after the move is not resurrected by the next read", async () => {
		const { root, allowed } = await scratch();
		await seedLegacy(allowed);
		const first = createFsPlugin({ root });
		expect((await call<{ paths: string[] }>(first, "scopeList")).paths).toContain(allowed);
		await call(first, "scopeRevoke", { path: allowed });

		// A fresh plugin is a fresh process: the legacy file still exists, and the marker is what stops
		// the revoked path coming back.
		const second = createFsPlugin({ root });
		expect((await call<{ paths: string[] }>(second, "scopeList")).paths).not.toContain(allowed);
	});

	test("an existing per-app store is never overwritten by the legacy one", async () => {
		const { root, allowed } = await scratch();
		await seedLegacy(allowed);
		const own = join(root, "own");
		await mkdir(own, { recursive: true });
		await mkdir(root, { recursive: true });
		await writeFile(join(root, SCOPE_FILE), `${JSON.stringify([own], null, "\t")}\n`);
		const plugin = createFsPlugin({ root });
		const { paths } = await call<{ paths: string[] }>(plugin, "scopeList");
		expect(paths).toContain(own);
		expect(paths).not.toContain(allowed);
	});

	test("no legacy file means no migration and no marker", async () => {
		const { root } = await scratch();
		const plugin = createFsPlugin({ root });
		expect((await call<{ paths: string[] }>(plugin, "scopeList")).paths).toEqual([]);
		expect(await stat(join(root, SCOPE_MIGRATED)).catch(() => undefined)).toBeUndefined();
	});

	test("a corrupt legacy file is not a migration", async () => {
		const { root } = await scratch();
		const legacy = legacyStorePath();
		await mkdir(join(legacy, ".."), { recursive: true });
		await writeFile(legacy, "not json");
		const plugin = createFsPlugin({ root });
		expect((await call<{ paths: string[] }>(plugin, "scopeList")).paths).toEqual([]);
		expect(await stat(join(root, SCOPE_MIGRATED)).catch(() => undefined)).toBeUndefined();
	});
});
