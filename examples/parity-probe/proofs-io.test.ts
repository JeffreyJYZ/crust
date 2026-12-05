import { expect, test } from "bun:test";
import { createOpenerPlugin } from "crust/plugin";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { proveOpener } from "./proofs-io.ts";

test("the opener proof passes without revealing anything", async () => {
	expect(await proveOpener()).toBe(true);
});

test("a faked reveal answers the typed shape and refuses a missing path", async () => {
	const dir = join("/tmp", `parity-opener-test-${process.pid}-${Date.now()}`);
	mkdirSync(dir, { recursive: true });
	const file = join(dir, "reveal-me.txt");
	writeFileSync(file, "x", "utf8");
	try {
		const seen: { path?: string } = {};
		const fake = {
			openPath: () => ({ status: 0, reason: "faked" }),
			openUrl: () => ({ status: 0, reason: "faked" }),
			revealItem: (target: string) => {
				if (!existsSync(target)) {
					return { status: 1, reason: `no path at ${target}` };
				}
				seen.path = target;
				return { status: 0, reason: "faked" };
			},
		};
		const plugin = createOpenerPlugin(fake);
		const answer = (await plugin.commands.revealItem({ path: file })) as {
			ok?: boolean;
			revealed?: unknown;
			path?: unknown;
		};
		expect(answer.ok).toBe(true);
		expect(answer.revealed).toBe(true);
		expect(answer.path).toBe(file);
		expect(seen.path).toBe(file);

		const missing = (await plugin.commands.revealItem({
			path: join(dir, "no-such-file.txt"),
		})) as { ok?: boolean; code?: string };
		expect(missing.ok).toBe(false);
		expect(missing.code).toBe("not-found");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});