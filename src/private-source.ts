/**
 * A private place to materialise the embedded C shim before `cc()` compiles it.
 *
 * A world-writable temp path whose name is derived only from the source hash is predictable: another
 * local process can create that file first, and `existsSync` follows a symlink, so its C is compiled
 * into the app. The guard is a per-user directory created 0700, a file created 0600 with O_EXCL, and
 * an `lstat` that refuses a symlink, a foreign owner or loose permissions on either one. An existing
 * file is reused only when its bytes are exactly the source we meant to compile, so a same-user
 * process that pre-created it cannot inject C either.
 */

import { lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Owner of this process, where the platform has one. Windows has no numeric uid. */
const owner = (): number | undefined =>
	typeof process.getuid === "function" ? process.getuid() : undefined;

/** Refuse a directory that is a link, belongs to somebody else, or is traversable by others. */
function checkDirectory(path: string): void {
	const info = lstatSync(path);
	const uid = owner();
	if (!info.isDirectory() || info.isSymbolicLink())
		throw new Error(`crust: shim directory ${path} is not a private directory`);
	if (uid !== undefined && info.uid !== uid)
		throw new Error(`crust: shim directory ${path} is owned by ${info.uid}, not ${uid}`);
	if ((info.mode & 0o077) !== 0)
		throw new Error(`crust: shim directory ${path} is group/world accessible`);
}

/** The same rule for the file: a regular file, ours, unreadable by others, with our bytes. */
function checkFile(path: string, source: string): void {
	const info = lstatSync(path);
	const uid = owner();
	if (!info.isFile() || info.isSymbolicLink())
		throw new Error(`crust: shim source ${path} is not a regular file`);
	if (uid !== undefined && info.uid !== uid)
		throw new Error(`crust: shim source ${path} is owned by ${info.uid}, not ${uid}`);
	if ((info.mode & 0o077) !== 0)
		throw new Error(`crust: shim source ${path} is group/world accessible`);
	if (readFileSync(path, "utf8") !== source)
		throw new Error(`crust: shim source ${path} does not match the embedded shim`);
}

/**
 * Write `source` to `<private dir>/<name>` and return the path. `name` may be predicted; the
 * directory and the O_EXCL create are what make pre-emption impossible.
 */
export function privateSourcePath(name: string, source: string): string {
	const uid = owner();
	const root = join(tmpdir(), uid === undefined ? "crust-src" : `crust-src-${uid}`);
	mkdirSync(root, { recursive: true, mode: 0o700 });
	checkDirectory(root);

	const path = join(root, name);
	try {
		// "wx" is O_CREAT|O_EXCL: a pre-created file *or symlink* fails here rather than being
		// silently accepted the way existsSync + writeFileSync did.
		writeFileSync(path, source, { encoding: "utf8", flag: "wx", mode: 0o600 });
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
		checkFile(path, source);
	}
	return path;
}
