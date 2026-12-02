/**
 * The one-time notice that persisted `fs` grants were **not** carried over from the machine-wide
 * store into the per-app one.
 *
 * Before per-app roots, every crust app read and wrote `~/Library/Application Support/crust/scope.json`.
 * That file has no app attribution — a grant list is just absolute paths — so it cannot be split per
 * app. Copying it into each app's new store would hand every app the grants every *other* app ever
 * accepted, which is exactly the cross-app boundary violation the per-app root exists to fix.
 *
 * So nothing is imported. The per-app store starts empty, the shared file is left untouched so an
 * operator can inspect it, and one `warn` line says the grants must be re-granted. The marker is
 * written only after the (empty) per-app store is durable, so a crash between the two re-runs one
 * harmless notice rather than resurrecting a grant a user revoked.
 */

import { stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { logEvent } from "@/logging/logger";

import { readStore, SCOPE_FILE, writeStore } from "./fs-scope-store.ts";

/** How the notice stays once-only; its own name, so `scope.json` stays the only grant list. */
export const SCOPE_MIGRATED = "scope.migrated";

/** The machine-wide store every app shared before per-app roots. */
export function legacyStorePath(): string {
	const home = process.env.HOME ?? "";
	return join(home, "Library", "Application Support", "crust", SCOPE_FILE);
}

/**
 * The grants this store should load: **its own entries only**.
 *
 * A missing per-app store is the first read after the per-app root landed. If the shared store still
 * holds grants, say once that they were not carried over and why. Nothing is copied and the shared
 * file is not deleted — a migration that invented attribution for an unattributable list would leak
 * one app's grants into every other app.
 */
export async function loadScopeGrants(file: string): Promise<string[]> {
	const own = await readStore(file);
	// An existing per-app store is already this app's answer; only a first read can notice.
	if ((await stat(file).catch(() => undefined))?.isFile() === true) return own;
	if (
		(await stat(join(dirname(file), SCOPE_MIGRATED)).catch(() => undefined))?.isFile() === true
	) {
		return own;
	}
	const legacy = legacyStorePath();
	if (legacy === file) return own;
	if ((await stat(legacy).catch(() => undefined))?.isFile() !== true) return own;
	const abandoned = (await readStore(legacy)).length;
	if (abandoned === 0) return own;
	// Make the (empty) per-app store durable first: a crash after this and before the marker
	// re-runs one notice; a crash the other way round would let a revoke be overwritten later.
	await writeStore(file, own);
	await writeFile(join(dirname(file), SCOPE_MIGRATED), `${new Date().toISOString()}\n`, {
		mode: 0o600,
	});
	logEvent({
		level: "warn",
		source: "plugin",
		event: "fs.scope-legacy-abandoned",
		msg:
			`fs did not carry over the ${abandoned} persisted scope grant(s) in the shared store ${legacy}: ` +
			`that file has no app attribution, so copying it would give this app another app's grants — ` +
			`re-grant any path this app still needs through fs.scope in the app config`,
		fields: { path: file, legacy, count: abandoned },
	});
	return own;
}
