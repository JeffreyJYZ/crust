/**
 * The temp-home plumbing `crust:autostart`'s suites share: one scratch home per test, the typed call
 * into the command table, and the macOS bundle builder. Split out so the darwin suite and the
 * other-platform one name one copy rather than two.
 */

import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { type AutostartResult, createAutostartPlugin } from "@/plugins/autostart";

export const ID = "land.jyz.example";

export async function scratch(): Promise<string> {
	return await mkdtemp(join(tmpdir(), "crust-autostart-"));
}

export async function call(
	plugin: ReturnType<typeof createAutostartPlugin>,
	name: string,
	args?: unknown,
): Promise<AutostartResult> {
	const table = plugin.commands as Record<string, (input?: unknown) => Promise<AutostartResult>>;
	const handler = table[name];
	if (handler === undefined) throw new Error(`no command ${name}`);
	return await handler(args);
}

/** A minimal `.app` bundle, with or without the id launchd names the plist for. */
export async function bundle(home: string, id?: string): Promise<string> {
	const app = join(home, "Example.app");
	await mkdir(join(app, "Contents"), { recursive: true });
	if (id !== undefined) {
		await writeFile(
			join(app, "Contents", "Info.plist"),
			`<plist><dict><key>CFBundleIdentifier</key>\n<string>${id}</string></dict></plist>`,
			"utf8",
		);
	}
	return app;
}
