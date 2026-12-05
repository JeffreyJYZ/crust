/**
 * The sidecar's share of the quiet-window class. The window fix first landed only on the shell, so a
 * sidecar writer flushing every 150 ms kept 1 of 8 rows. One helper now serves both plugins, and
 * there is no default ceiling to cut a live writer whose total runtime exceeds it.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createSidecarPlugin, type SidecarStdout } from "./sidecar";
import { type FakeSidecar, fakeSidecar } from "./sidecar-fake";

let root: string;
let fake: FakeSidecar;

beforeEach(async () => {
	root = await mkdtemp(join(tmpdir(), "crust-sidecar-slow-"));
	await writeFile(join(root, "tool"), "", { mode: 0o644 });
	fake = fakeSidecar();
});

afterEach(async () => {
	await rm(root, { recursive: true, force: true });
});

describe("a sidecar writer slower than the quiet window", () => {
	test("keeps every row at a 150 ms flush after the child has exited", async () => {
		const seen: SidecarStdout[] = [];
		const plugin = createSidecarPlugin({
			names: ["tool"],
			dir: root,
			spawn: fake.spawn,
		});
		const table = plugin.commands as unknown as Record<
			string,
			(args: unknown, ctx: unknown) => Promise<unknown>
		>;
		await table.spawn?.(
			{ name: "tool" },
			{
				emit: (event: string, data: unknown) =>
					void (event === "sidecar-stdout" && seen.push(data as SidecarStdout)),
			},
		);
		const rows = 8;
		for (let n = 1; n <= rows; n++) {
			fake.out(`row-${n}\n`);
			await Bun.sleep(150);
		}
		await fake.exit(0);
		// Wait for the drain to flush the last row instead of a fixed sleep. The quiet window is
		// 750 ms, so poll until every row has arrived or a 2 s ceiling fires.
		const deadline = Date.now() + 2000;
		while (seen.length < rows && Date.now() < deadline) await Bun.sleep(25);
		expect(seen.map((s) => s.text)).toEqual(
			Array.from({ length: rows }, (_, index) => `row-${index + 1}`),
		);
	}, 15000);
});
