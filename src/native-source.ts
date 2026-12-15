/**
 * Private cache for C sources that `cc()` compiles at launch. The filename is a hash of shipped
 * source, so it is predictable to any local user; writing it to a shared /tmp and asking `existsSync`
 * let that user pre-create a symlink or a foreign file and have its C compiled into the process.
 *
 * The cache lives under the user's own XDG cache dir, is created 0700, and every existing entry is
 * checked with `lstat` (never `stat`), so neither a symlink nor another user's file is compiled.
 * A complete file is published by rename, so a crashed write cannot leave a truncated entry behind.
 *
 * Windows has no `getuid` and reports a coarse mode for every file. There the owner and permission
 * baseline comes from a file and directory created here with `wx` and 0600/0700; the cache root is
 * under the user's profile, whose ACL keeps other local users out. Every platform still compares
 * an existing entry against that baseline. No platform skips the check.
 */
import { createHash, randomUUID } from "node:crypto";
import {
	closeSync,
	lstatSync,
	mkdirSync,
	openSync,
	readFileSync,
	renameSync,
	rmdirSync,
	unlinkSync,
	writeSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** What `lstat` saw for one cached source, in the shape the ownership gate needs. */
export interface SourceFileInfo {
	symlink: boolean;
	regular: boolean;
	uid: number;
	mode: number;
}

/** Owner and permission bits an entry must match to count as ours. */
export interface SourceBaseline {
	uid: number;
	fileBits: number;
	dirBits: number;
}

/** A private file and directory just created here, for a platform without `getuid`. */
function createdBaseline(dir: string): SourceBaseline {
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const probeDir = join(dir, `${randomUUID()}.probe-dir`);
	mkdirSync(probeDir, { mode: 0o700 });
	const probe = join(probeDir, `${randomUUID()}.probe`);
	const fd = openSync(probe, "wx", 0o600);
	try {
		writeSync(fd, "", 0, "utf8");
	} finally {
		closeSync(fd);
	}
	try {
		const file = lstatSync(probe);
		const parent = lstatSync(probeDir);
		return { uid: file.uid, fileBits: file.mode & 0o022, dirBits: parent.mode & 0o077 };
	} finally {
		unlinkSync(probe);
		rmdirSync(probeDir);
	}
}

/** POSIX uses the process uid and strict bits; elsewhere use a file we just created privately. */
export function sourceBaseline(dir = nativeSourceDir()): SourceBaseline {
	const uid = typeof process.getuid === "function" ? process.getuid() : -1;
	return uid >= 0 ? { uid, fileBits: 0, dirBits: 0 } : createdBaseline(dir);
}

/** The uid every cached source must belong to, on a platform with one. */
export function sourceOwner(): number {
	return sourceBaseline().uid;
}

/** Refuse anything but a private, regular file matching the owner and bits of a file we create. */
export function assertPrivateSource(
	path: string,
	info: SourceFileInfo,
	baseline = sourceBaseline(),
): void {
	if (info.symlink) throw new Error(`crust: refusing symlinked native source ${path}`);
	if (!info.regular) throw new Error(`crust: refusing non-file native source ${path}`);
	if (info.uid !== baseline.uid)
		throw new Error(
			`crust: native source ${path} belongs to uid ${info.uid}, not ${baseline.uid}`,
		);
	if ((info.mode & 0o022) !== baseline.fileBits)
		throw new Error(`crust: native source ${path} is writable by group or others`);
}

/** The per-user cache root, overridable by the standard XDG variable. */
export function nativeSourceDir(): string {
	const base = process.env.XDG_CACHE_HOME || join(homedir(), ".cache");
	return join(base, "crust", "native");
}

/** Verify the directory itself: a symlink planted ahead of us must not redirect the cache. */
function privateDir(dir: string, baseline: SourceBaseline): void {
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const stat = lstatSync(dir);
	if (stat.isSymbolicLink() || !stat.isDirectory())
		throw new Error(`crust: native source directory ${dir} is not a directory`);
	if (stat.uid !== baseline.uid || (stat.mode & 0o077) !== baseline.dirBits)
		throw new Error(`crust: native source directory ${dir} is not private to this user`);
}

/** The content-hashed path a source compiles from. Exposed so a test can plant a hostile file. */
export function nativeSourcePath(name: string, source: string, dir = nativeSourceDir()): string {
	const hash = createHash("sha256").update(source).digest("hex").slice(0, 16);
	return join(dir, `${name}-${hash}.c`);
}

/**
 * Return a private, verified path holding exactly `source`. An existing entry is never overwritten:
 * a different byte count or a foreign owner is refused by name instead of being compiled.
 */
export function materialiseNativeSource(
	name: string,
	source: string,
	dir = nativeSourceDir(),
): string {
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const baseline = sourceBaseline(dir);
	privateDir(dir, baseline);
	const path = nativeSourcePath(name, source, dir);
	try {
		const stat = lstatSync(path);
		assertPrivateSource(
			path,
			{ symlink: stat.isSymbolicLink(), regular: stat.isFile(), uid: stat.uid, mode: stat.mode },
			baseline,
		);
		if (readFileSync(path, "utf8") !== source)
			throw new Error(
				`crust: native source ${path} does not match the shipped source; refusing to compile it`,
			);
		return path;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
	}
	// Write the whole file privately, then publish by rename. A second launcher may race; both
	// write identical bytes, and neither ever compiles a partially written file.
	const temp = join(dir, `${name}-${randomUUID()}.tmp`);
	const fd = openSync(temp, "wx", 0o600);
	try {
		writeSync(fd, source, 0, "utf8");
	} finally {
		closeSync(fd);
	}
	renameSync(temp, path);
	return path;
}
