/**
 * The page path's authority: a page value is data, never identity. The bridge
 * calls these same handlers, so a foreign lock id or a chosen pid is refused
 * here before it reaches the filesystem or the activation adapter.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isCrustError } from "../bridge/errors";
import {
	createSingleInstancePlugin,
	type SingleInstanceAdapter,
	type SingleInstanceArgs,
} from "./single-instance";

const OWN_ID = "land.jyz.notes";
const FOREIGN_ID = "land.jyz.victim";
const FOREIGN_PID = 4242;

const dirs: string[] = [];

function tempDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "crust-single-authority-"));
	dirs.push(dir);
	return dir;
}

afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function pluginIn(dir: string, adapter?: SingleInstanceAdapter) {
	return createSingleInstancePlugin({ dir, adapter, id: OWN_ID });
}

function badRequest(run: () => unknown): unknown {
	try {
		run();
	} catch (error) {
		expect(isCrustError(error)).toBe(true);
		expect((error as { code?: string }).code).toBe("bad-request");
		return error;
	}
	throw new Error("expected a bad-request refusal");
}

describe("the page path", () => {
	test("acquire refuses a foreign id and creates no lock", () => {
		const dir = tempDir();
		const error = badRequest(() => pluginIn(dir).commands.acquire({ id: FOREIGN_ID }));

		expect(String((error as Error).message)).toContain("lock id comes from config");
		expect(readdirSync(dir)).toEqual([]);
	});

	test("a plugin with no configured id refuses every page id", () => {
		const dir = tempDir();
		const plugin = createSingleInstancePlugin({ dir });

		badRequest(() => plugin.commands.acquire({ id: OWN_ID }));
		expect(readdirSync(dir)).toEqual([]);
	});

	test("activate refuses a pid the instance does not own, and the adapter is never called", async () => {
		const raised: number[] = [];
		const plugin = pluginIn(tempDir(), {
			activate(pid) {
				raised.push(pid);
				return { status: 0, reason: `raised ${pid}` };
			},
		});
		plugin.commands.acquire({ id: OWN_ID });

		await expect(plugin.commands.activate({ pid: FOREIGN_PID })).rejects.toThrow(
			"not one the page chose",
		);
		expect(raised).toEqual([]);
	});

	test("activate before any acquire has no recorded pid to raise", async () => {
		const raised: number[] = [];
		const plugin = pluginIn(tempDir(), {
			activate(pid) {
				raised.push(pid);
				return { status: 0, reason: `raised ${pid}` };
			},
		});

		await expect(plugin.commands.activate({ pid: process.pid })).rejects.toThrow(
			"recorded from its own lock",
		);
		expect(raised).toEqual([]);
	});

	test("the recorded pid still raises through the adapter", async () => {
		const raised: number[] = [];
		const plugin = pluginIn(tempDir(), {
			activate(pid) {
				raised.push(pid);
				return { status: 0, reason: `raised ${pid}` };
			},
		});
		plugin.commands.acquire({ id: OWN_ID });

		const answer = await plugin.commands.activate({ pid: process.pid });
		expect(raised).toEqual([process.pid]);
		expect(answer).toMatchObject({ activated: true, status: 0 });
	});

	test("release refuses a foreign id too", () => {
		const dir = tempDir();
		const plugin = pluginIn(dir);
		plugin.commands.acquire({ id: OWN_ID });

		badRequest(() => plugin.commands.release({ id: FOREIGN_ID }));
		expect(readdirSync(dir)).toEqual([`${OWN_ID}.lock`]);
	});

	test("malformed arguments still throw TypeError", async () => {
		const plugin = pluginIn(tempDir());

		expect(() => plugin.commands.acquire({ id: "" })).toThrow(TypeError);
		expect(() => plugin.commands.acquire({} as SingleInstanceArgs)).toThrow(TypeError);
		await expect(plugin.commands.activate({ pid: 0 })).rejects.toThrow(TypeError);
	});
});
