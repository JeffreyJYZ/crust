/**
 * The e2e fixture is a real config file, so a typo in its grants would only show up after a build
 * and a GUI launch. Load it with crust's own loader here: the labels the driver creates must be
 * declared, while only `main` and `other` open at startup.
 */
import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "@/config/load.ts";
import { CONFIG_SOURCE } from "./config.ts";
import { PAGE_SOURCE } from "./page.ts";

test("the window e2e config parses and declares every label the driver creates", async () => {
	const dir = await mkdtemp(join(tmpdir(), "crust-window-config-"));
	try {
		await writeFile(join(dir, "crust.config.ts"), CONFIG_SOURCE);
		const { config } = await loadConfig({ dir });
		expect(config.windows.map((window) => window.label)).toEqual(["main", "other"]);
		const declared = new Set([
			...config.windows.map((window) => window.label),
			...Object.keys(config.security?.grants ?? {}),
		]);
		for (const label of ["relative", "absolute", "spawn", "master"]) {
			expect(declared.has(label)).toBe(true);
			expect(PAGE_SOURCE).toContain(`label: "${label}"`);
		}
		// The privileged label is declared but never opened: a create naming it is a refusal, not
		// a duplicate-label answer from an already open window.
		expect(config.windows.some((window) => window.label === "master")).toBe(false);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});
