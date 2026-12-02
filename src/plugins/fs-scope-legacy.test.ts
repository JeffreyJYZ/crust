/**
 * Persisted `fs` grants must never cross an app boundary.
 *
 * Before per-app roots every app shared `…/crust/scope.json`, a list of absolute paths with no app
 * attribution. `1b626a0` moved the store per app (which silently abandoned those grants) and the
 * first attempt at a fix copied the whole shared list into each app's new store — handing every app
 * every other app's grants, reintroducing the cross-app leak the per-app root exists to fix.
 *
 * So the rule under test is: **nothing is imported**. The per-app store starts empty, one notice is
 * produced, and a shared file is left alone for an operator to inspect.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configureLogger, flushLogger, resetLogger, tailRecords } from "@/logging/logger";
import { createFsPlugin } from "@/plugins/fs";
import { legacyStorePath, SCOPE_MIGRATED } from "@/plugins/fs-scope-legacy";
import { SCOPE_FILE } from "@/plugins/fs-scope-store";

type Plugin = ReturnType<typeof createFsPlugin>;

const temps: string[] = [];
const savedHome = process.env.HOME;

/** A scratch tree with a per-app root and a directory some app once granted. */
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

/** The shared store as a previous build left it: one grant, with no app attribution. */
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

describe("a shared grant list is never imported into a per-app store", () => {
	test("an app with no store does not receive another app's grants", async () => {
		const { root, allowed } = await scratch();
		await seedLegacy(allowed);
		// A configured (but empty) scope is what makes the boundary observable: an unscoped app
		// reads everything by design, so only a scoped one can prove the grant was not carried.
		const plugin = createFsPlugin({ allow: [], root });
		expect((await call<{ paths: string[] }>(plugin, "scopeList")).paths).toEqual([]);
		await expect(
			call(plugin, "readTextFile", { path: join(allowed, "kept.md") }),
		).rejects.toMatchObject({ code: "outside-scope" });
	});

	test("the shared file is left untouched for an operator to inspect", async () => {
		const { root, allowed } = await scratch();
		const legacy = await seedLegacy(allowed);
		const before = await readFile(legacy, "utf8");
		createFsPlugin({ root });
		await call(createFsPlugin({ root }), "scopeList");
		expect(await readFile(legacy, "utf8")).toBe(before);
	});

	test("a notice is produced once, and a second open produces no second notice", async () => {
		const { root, allowed } = await scratch();
		await seedLegacy(allowed);
		// Point the logger at a scratch dir so the notice is read as a real record, not a stub.
		const logs = await mkdtemp(join(tmpdir(), "crust-scope-log-"));
		temps.push(logs);
		configureLogger({ dir: logs });
		try {
			await call(createFsPlugin({ root }), "scopeList");
			await flushLogger();
			// A fresh plugin is a fresh process: the marker is what stops the second notice.
			await call(createFsPlugin({ root }), "scopeList");
			await flushLogger();
			const { records } = await tailRecords({ limit: 100 });
			const notices = records.filter(
				(record) => "event" in record && record.event === "fs.scope-legacy-abandoned",
			);
			expect(notices.length).toBe(1);
			const [notice] = notices;
			expect(notice !== undefined && "level" in notice ? notice.level : undefined).toBe(
				"warn",
			);
			expect((await stat(join(root, SCOPE_MIGRATED))).isFile()).toBe(true);
		} finally {
			resetLogger();
		}
	});

	test("a revoke after the notice stays revoked", async () => {
		const { root, allowed } = await scratch();
		await seedLegacy(allowed);
		const first = createFsPlugin({ root, grants: "page" });
		await call(first, "scopeList");
		await call(first, "scopeAllow", { path: allowed });
		expect((await call<{ paths: string[] }>(first, "scopeList")).paths).toContain(allowed);
		await call(first, "scopeRevoke", { path: allowed });

		// The shared file still names the path; the marker must stop it coming back.
		const second = createFsPlugin({ root });
		expect((await call<{ paths: string[] }>(second, "scopeList")).paths).not.toContain(allowed);
	});

	test("an existing per-app store is untouched and no notice is written", async () => {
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
		expect(await stat(join(root, SCOPE_MIGRATED)).catch(() => undefined)).toBeUndefined();
	});

	test("no shared file means no notice and no marker", async () => {
		const { root } = await scratch();
		const plugin = createFsPlugin({ root });
		expect((await call<{ paths: string[] }>(plugin, "scopeList")).paths).toEqual([]);
		expect(await stat(join(root, SCOPE_MIGRATED)).catch(() => undefined)).toBeUndefined();
	});

	test("a corrupt shared file is not a notice", async () => {
		const { root } = await scratch();
		const legacy = legacyStorePath();
		await mkdir(join(legacy, ".."), { recursive: true });
		await writeFile(legacy, "not json");
		const plugin = createFsPlugin({ root });
		expect((await call<{ paths: string[] }>(plugin, "scopeList")).paths).toEqual([]);
		expect(await stat(join(root, SCOPE_MIGRATED)).catch(() => undefined)).toBeUndefined();
	});
});
