/**
 * `crust:database`'s name rule: a page asks for a **name**, and the name resolves inside the app's
 * data directory. `../`, an absolute path, a separator or a drive letter is refused by name, so a
 * page cannot describe a second escape shape the way Butter's `join(dir, name)` allows.
 *
 * The containment test is `fs-scope-path.ts` — `canonical` then `contains` — so one rule serves
 * `fs` and `database` and neither can drift from the other.
 */

import { chmod, mkdir, open } from "node:fs/promises";
import { dirname, isAbsolute, join, sep } from "node:path";

import { CrustError } from "../bridge/errors";
import { canonical, contains } from "./fs-scope-path.ts";
import { defaultStateRoot } from "./window-persist-store.ts";

/** The suffix a name carries once it is a file; `notes` and `notes.sqlite` are the same database. */
export const DATABASE_SUFFIX = ".sqlite";

/** Names are a token, not a path: letters, digits, `_`, `-` and one dot for the suffix. */
const NAME = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

export interface DatabasePathOptions {
	/** Data directory the database file sits under. Defaults to the app's Application Support. */
	root?: string;
	/** App id naming the default root. */
	app?: string;
}

/** The data directory a name resolves inside. */
export function databaseRoot(options: DatabasePathOptions = {}): string {
	return options.root ?? defaultStateRoot(options.app ?? "crust");
}

/**
 * The absolute file a name refers to, or `bad-request` naming what about it is not a name.
 * Everything is checked before the file is created, so a refused name leaves nothing behind.
 */
export function databaseFile(name: unknown, options: DatabasePathOptions = {}): string {
	if (typeof name !== "string" || name.trim() === "") {
		throw new CrustError("bad-request", 'database.open: "name" must be a non-empty string');
	}
	if (isAbsolute(name) || name.includes(sep) || name.includes("/") || name.includes("\\")) {
		throw new CrustError(
			"bad-request",
			`database.open: ${name} is a path, not a name — a name resolves inside the app's data directory`,
		);
	}
	if (name === "." || name === ".." || name.startsWith("..") || name.includes("..")) {
		throw new CrustError(
			"bad-request",
			`database.open: ${name} may not walk out of the app's data directory`,
		);
	}
	if (!NAME.test(name)) {
		throw new CrustError(
			"bad-request",
			`database.open: ${name} is not a database name — letters, digits, "_", "-" and "." only`,
		);
	}
	return join(
		databaseRoot(options),
		name.endsWith(DATABASE_SUFFIX) ? name : `${name}${DATABASE_SUFFIX}`,
	);
}

/** The main file plus the journal siblings, in the order SQLite writes them. */
const SIBLING_SUFFIXES = ["-wal", "-shm", "-journal"] as const;

/**
 * Set the main file and any journal sibling already on disk to `0600`.
 *
 * A SQLite database is not one file: WAL mode adds `-wal` and `-shm` beside it, and a rollback
 * journal adds `-journal`. A database that was written by an earlier build (or by any other tool)
 * leaves those siblings at the umask default, so tightening only the main file leaves a checkpoint
 * readable by every local user — the exact read the 0600 fix exists to stop. SQLite copies the main
 * file's mode onto siblings it creates, so a fresh set already inherits `0600`; this covers the set
 * that was already there.
 */
export async function tightenDatabaseFiles(target: string): Promise<void> {
	await chmod(target, 0o600);
	for (const suffix of SIBLING_SUFFIXES) {
		// A missing sibling is the normal case for a database SQLite has not written yet.
		await chmod(`${target}${suffix}`, 0o600).catch(() => undefined);
	}
}

/**
 * The canonical file, created with its directory, after that same path is proved inside the root.
 * The checked path is the path returned to SQLite: keeping the caller's name would reintroduce the
 * symlink the check just resolved, and a link swapped after the check could carry the open outside.
 * A symlink already sitting in the data directory is therefore resolved before it is opened too.
 */
export async function ensureDatabaseFile(
	name: unknown,
	options: DatabasePathOptions = {},
	/** A readonly open must not create or chmod a file it only reads. */
	readonly = false,
): Promise<string> {
	const file = databaseFile(name, options);
	const root = await canonical(databaseRoot(options));
	const target = await canonical(file);
	if (!contains(root, target)) {
		throw new CrustError(
			"bad-request",
			`database.open: ${file} resolves outside the app's data directory`,
		);
	}
	await mkdir(dirname(target), { recursive: true });
	if (!readonly) {
		// Creation mode is only a hint on an existing file, so tighten both paths: a newly
		// created database and one that was already sitting there with a looser mode.
		const created = await open(target, "a", 0o600);
		await created.close();
		await tightenDatabaseFiles(target);
	}
	return target;
}
