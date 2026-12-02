/**
 * Finding 10: `scope.json` is a persisted grant list. The runtime used to build both `fs` scope
 * instances without a root, so every app read and revoked grants from one bare `crust` directory.
 * Two app ids must now get two files, and one app's revoke cannot change the other's.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { SCOPE_FILE } from "@/plugins/fs-scope.ts";
import { corePlugins } from "@/plugins";
import { defaultStateRoot } from "@/plugins/window-persist-store";
import { nativePlugins } from "@/runtime-plugins.ts";

type Call = (name: string, args?: unknown) => Promise<any>;

const roots: string[] = [];
const temps: string[] = [];

async function scratch(): Promise<string> {
	const dir = await realpath(await mkdtemp(join(tmpdir(), "crust-scope-per-app-")));
	temps.push(dir);
	return dir;
}

async function fsCommands(app: string): Promise<Call> {
	const plugins = await nativePlugins(
		corePlugins,
		undefined,
		{ app, fs: { scope: ["/tmp"] } },
		"win32",
	);
	const plugin = plugins.find((entry) => entry.name === "fs");
	if (plugin === undefined) throw new Error("fs is not registered");
	const table = plugin.commands as unknown as Record<
		string,
		(args?: unknown) => Promise<unknown>
	>;
	return async (name, args) => {
		const handler = table[name];
		if (handler === undefined) throw new Error(`no command ${name}`);
		return await handler(args);
	};
}

afterEach(async () => {
	for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
	for (const dir of temps.splice(0)) await rm(dir, { recursive: true, force: true });
});

describe("persisted fs grants are per app", () => {
	test("two app ids read different scope.json files, and one revoke leaves the other intact", async () => {
		const seed = Date.now();
		const idA = `land.jyz.scope-alpha-${seed}`;
		const idB = `land.jyz.scope-beta-${seed}`;
		const rootA = defaultStateRoot(idA);
		const rootB = defaultStateRoot(idB);
		roots.push(rootA, rootB);
		const dir = await scratch();
		const pathA = join(dir, "alpha");
		const pathB = join(dir, "beta");
		await mkdir(pathA);
		await mkdir(pathB);
		for (const [root, path] of [
			[rootA, pathA],
			[rootB, pathB],
		] as const) {
			await mkdir(root, { recursive: true });
			await writeFile(join(root, SCOPE_FILE), `${JSON.stringify([path], null, "\t")}\n`);
		}

		const a = await fsCommands(idA);
		const b = await fsCommands(idB);
		// Both also carry the configured /tmp prefix; the persisted grants are the distinguishing part.
		expect((await a("scopeList")).paths).toContain(pathA);
		expect((await a("scopeList")).paths).not.toContain(pathB);
		expect((await b("scopeList")).paths).toContain(pathB);
		expect((await b("scopeList")).paths).not.toContain(pathA);

		expect(await a("scopeRevoke", { path: pathA })).toMatchObject({ ok: true });
		expect(JSON.parse(await readFile(join(rootA, SCOPE_FILE), "utf8"))).toEqual([]);
		expect(JSON.parse(await readFile(join(rootB, SCOPE_FILE), "utf8"))).toEqual([pathB]);
	});
});
