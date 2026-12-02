/**
 * The one-time move of persisted `fs` grants from the machine-wide store to the per-app one.
 *
 * Before per-app roots, every crust app read and wrote `~/Library/Application Support/crust/scope.json`,
 * so a grant a user accepted through `fs.scopeAllow` lived there and nowhere else. The per-app root is
 * the correct home, but the move abandoned those grants silently — unlike the vault, which at least
 * says why it is empty. This copies the entries across the first time a per-app store is read and
 * leaves a marker, so the copy happens once:
 *
 * - the marker outlives a later `scopeRevoke`, so a revoked grant is never resurrected;
 * - when an override makes the legacy path the per-app path, nothing is copied;
 * - a missing, corrupt or empty legacy file is not a migration, so it writes no marker.
 *
 * A merge, never an overwrite: a per-app store that already has entries keeps them.
 */

import { stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { logEvent } from "@/logging/logger";

import { readStore, SCOPE_FILE, writeStore } from "./fs-scope-store.ts";

/** How this migration stays once-only; its own name, so `scope.json` stays the only grant list. */
export const SCOPE_MIGRATED = "scope.migrated";

/** The machine-wide store every app shared before per-app roots. */
export function legacyStorePath(): string {
	const home = process.env.HOME ?? "";
	return join(home, "Library", "Application Support", "crust", SCOPE_FILE);
}

/**
 * The grants this store should load: its own entries, with the legacy shared ones merged in exactly
 * once. Every failure short of a real copy is empty-handed and silent — a migration must never stop
 * an app from reading the grants it can see.
 */
export async function loadScopeGrants(file: string): Promise<string[]> {
	const own = await readStore(file);
	// An existing per-app store is already this app's answer; only a first read can migrate.
	if ((await stat(file).catch(() => undefined))?.isFile() === true) return own;
	if (
		(await stat(join(dirname(file), SCOPE_MIGRATED)).catch(() => undefined))?.isFile() === true
	) {
		return own;
	}
	const legacy = legacyStorePath();
	if (legacy === file) return own;
	if ((await stat(legacy).catch(() => undefined))?.isFile() !== true) return own;
	const carried = await readStore(legacy);
	if (carried.length === 0) return own;
	await writeStore(file, carried);
	// Written after the store, so a crash between the two re-runs one harmless copy rather than
	// losing a grant.
	await writeFile(join(dirname(file), SCOPE_MIGRATED), `${new Date().toISOString()}\n`, {
		mode: 0o600,
	});
	logEvent({
		level: "info",
		source: "plugin",
		event: "fs.scope-migrated",
		msg: `fs moved ${carried.length} persisted scope grant(s) from the shared store ${legacy} to ${file}`,
		fields: { path: file, legacy, count: carried.length },
	});
	return carried;
}
