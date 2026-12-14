/**
 * Cross-process file lock for crust's read-modify-write stores. `withFileLock` used to be a
 * module-scoped `Map` of promises, which serialises commands inside one process only; two app
 * instances are two processes, so their writes raced and one dropped the other's keys. This
 * replaces it with a sidecar lock file created with `O_EXCL`, so the OS, not one process's
 * memory, decides who holds it.
 */

import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { CrustError } from "../bridge/errors";

/** Sidecar next to the protected file. */
export function fileLockPath(file: string): string {
	return `${file}.lock`;
}

export interface LockOptions {
	/** How long to wait for the lock before failing. Default 5000 ms. */
	timeoutMs?: number;
	/** Initial backoff between retries. Default 10 ms. */
	initialDelayMs?: number;
	/** Maximum backoff between retries. Default 100 ms. */
	maxDelayMs?: number;
}

const DEFAULT_TIMEOUT = 5000;
const DEFAULT_INITIAL = 10;
const DEFAULT_MAX = 100;

function codeOf(error: unknown): string | undefined {
	const code = (error as { code?: unknown } | null | undefined)?.code;
	return code === undefined ? undefined : String(code);
}

function isAlive(pid: number): boolean {
	if (pid === process.pid) return true;
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return codeOf(error) === "EPERM";
	}
}

function tryCreate(path: string): boolean {
	try {
		writeFileSync(path, `${process.pid}\n`, { flag: "wx", mode: 0o600 });
		return true;
	} catch (error) {
		if (codeOf(error) === "EEXIST") return false;
		throw error;
	}
}

function readPid(path: string): { pid: number | undefined; raw: string } | undefined {
	try {
		const raw = readFileSync(path, "utf8");
		const pid = Number.parseInt(raw.trim(), 10);
		return {
			pid: Number.isInteger(pid) && pid > 0 ? pid : undefined,
			raw,
		};
	} catch {
		return undefined;
	}
}

function dropIfUnchanged(path: string, raw: string): boolean {
	// Best-effort compare-and-delete using a hard link, matching single-instance's rule:
	// never unlink a lock whose bytes changed since they were read.
	let claim = "";
	try {
		const { linkSync } = require("node:fs") as { linkSync: (a: string, b: string) => void };
		claim = `${path}.${process.pid}.${Math.random().toString(36).slice(2)}.claim`;
		linkSync(path, claim);
	} catch (error) {
		if (codeOf(error) === "ENOENT") return false;
		// linkSync unavailable or failed; fall back to a guarded unlink.
		claim = "";
	}
	try {
		if (claim !== "") {
			const {
				readFileSync: rf,
				statSync: st,
				unlinkSync: un,
			} = require("node:fs") as {
				readFileSync: (p: string, e: string) => string;
				statSync: (p: string) => { nlink: number };
				unlinkSync: (p: string) => void;
			};
			if (rf(claim, "utf8") !== raw) return false;
			if (st(claim).nlink !== 2) return false;
			try {
				un(path);
			} catch (error) {
				if (codeOf(error) !== "ENOENT") throw error;
				return false;
			}
			return true;
		}
		// Fallback: only unlink when the bytes still match.
		if (readPid(path)?.raw !== raw) return false;
		try {
			unlinkSync(path);
		} catch (error) {
			if (codeOf(error) !== "ENOENT") throw error;
			return false;
		}
		return true;
	} finally {
		if (claim !== "") {
			try {
				(require("node:fs") as { unlinkSync: (p: string) => void }).unlinkSync(claim);
			} catch {
				// best effort
			}
		}
	}
}

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function acquireFileLock(
	file: string,
	options: LockOptions = {},
): Promise<() => void> {
	const path = fileLockPath(file);
	mkdirSync(dirname(path), { recursive: true });
	const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT;
	const initialDelay = options.initialDelayMs ?? DEFAULT_INITIAL;
	const maxDelay = options.maxDelayMs ?? DEFAULT_MAX;
	const deadline = Date.now() + timeoutMs;
	let delay = initialDelay;

	while (true) {
		if (tryCreate(path)) {
			return () => {
				// Only remove our own lock.
				const info = readPid(path);
				if (info?.pid === process.pid) {
					try {
						unlinkSync(path);
					} catch {
						// already gone
					}
				}
			};
		}
		const info = readPid(path);
		if (info !== undefined) {
			const holder = info.pid;
			// A lock bearing this process's own pid is held by another call in this
			// process, not by us: wait for it to release instead of re-entering.
			if (holder === undefined || !isAlive(holder)) {
				// Stale lock left by a dead (or unreadable) holder: take over,
				// but only when that pid is gone, never on a timeout alone.
				dropIfUnchanged(path, info.raw);
				// Retry immediately.
				continue;
			}
		}
		if (Date.now() >= deadline) {
			throw new CrustError(
				"lock-timeout",
				`file lock ${path} could not be acquired within ${timeoutMs} ms`,
			);
		}
		await sleep(Math.min(delay, Math.max(1, deadline - Date.now())));
		delay = Math.min(delay * 2, maxDelay);
	}
}

export async function withFileLock<T>(
	file: string,
	run: () => Promise<T>,
	options?: LockOptions,
): Promise<T> {
	const release = await acquireFileLock(file, options);
	try {
		return await run();
	} finally {
		release();
	}
}
