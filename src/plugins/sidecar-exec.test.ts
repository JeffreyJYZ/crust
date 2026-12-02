/**
 * C-9's decision, pinned: `sidecar.spawn` answering `ok: true` says the spawner returned, and on this
 * platform that is the same thing as "it exec'd". A missing execute bit and a bad interpreter line both
 * fail inside `Bun.spawn` with a typed `sidecar-missing`, so no ok can be handed out for them. The
 * pre-existing `sidecar-kill-honesty.test.ts` covers the one case left: a real binary that exits on its
 * own after a successful exec, which is reported through `sidecar-exit`, exactly like a daemon.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createSidecarPlugin } from "./sidecar";

let root: string;

beforeEach(async () => {
	root = await mkdtemp(join(tmpdir(), "crust-sidecar-exec-"));
});

afterEach(async () => {
	await rm(root, { recursive: true, force: true });
});

describe("a sidecar that cannot exec", () => {
	test("a file without the execute bit is refused at spawn, by name", async () => {
		const name = "notexec";
		await writeFile(join(root, name), "#!/bin/sh\necho hi\n", {
			mode: 0o644,
		});
		await chmod(join(root, name), 0o644);
		const plugin = createSidecarPlugin({ names: [name], dir: root });
		const answer = await plugin.commands.spawn({ name }, { emit: () => {} });
		expect(answer).toMatchObject({ ok: false, code: "sidecar-missing" });
		expect((answer as { message: string }).message).toContain("permission denied");
		expect(await plugin.commands.list({}, { emit: () => {} })).toMatchObject({ children: [] });
	}, 10000);

	test("a bad interpreter line is refused at spawn the same way", async () => {
		const name = "badinterp";
		await writeFile(join(root, name), "#!/nonexistent/interpreter\n", {
			mode: 0o755,
		});
		const plugin = createSidecarPlugin({ names: [name], dir: root });
		const answer = await plugin.commands.spawn({ name }, { emit: () => {} });
		expect(answer).toMatchObject({ ok: false, code: "sidecar-missing" });
		expect((answer as { message: string }).message).toContain("could not start");
	}, 10000);

	test("a real running child still answers ok and is listed", async () => {
		const name = "daemon";
		await writeFile(join(root, name), "#!/bin/sh\nsleep 5\n", {
			mode: 0o755,
		});
		const plugin = createSidecarPlugin({ names: [name], dir: root });
		const answer = await plugin.commands.spawn({ name }, { emit: () => {} });
		expect(answer).toMatchObject({ ok: true, name });
		expect((await plugin.commands.list({}, { emit: () => {} })).children).toHaveLength(1);
		if (answer.ok) await plugin.commands.kill({ id: answer.id }, { emit: () => {} });
	}, 10000);
});
