/**
 * `stronghold`'s file half: one JSON document of sealed entries under the app's data directory. A missing file is the
 * empty answer — that is the first `open` creating a store — while anything present but unreadable is `corrupt`, because
 * a half-parsed vault that reads as empty is the one answer a lock must never give. Writes are atomic and 0600.
 *
 * The on-disk constants and validator live beside this file in `stronghold-file-format.ts` and are
 * re-exported here, so every existing import path keeps working.
 */

import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { isStrongholdFile, kdfRefusal, refusedIterations } from "./stronghold-file-format.ts";
import {
	failure,
	reasonOf,
	type StrongholdFailure,
	type StrongholdFile,
} from "./stronghold-types.ts";

export * from "./stronghold-file-format.ts";

export type StoreRead =
	| { ok: true; file?: StrongholdFile }
	| { ok: false; code: "corrupt" | "io-error"; message: string };

export async function readStore(path: string): Promise<StoreRead> {
	let text: string;
	try {
		text = await readFile(path, "utf8");
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code;
		if (code === "ENOENT") return { ok: true };
		return { ok: false, code: "io-error", message: reasonOf(error) };
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return { ok: false, code: "corrupt", message: `${path} is not JSON` };
	}
	if (!isStrongholdFile(parsed)) {
		const claimed = refusedIterations(parsed);
		if (claimed !== undefined) {
			return {
				ok: false,
				code: "corrupt",
				message: `${path} asks for ${claimed} PBKDF2 rounds, which ${kdfRefusal(claimed)}`,
			};
		}
		return {
			ok: false,
			code: "corrupt",
			message: `${path} is not a stronghold store`,
		};
	}
	return { ok: true, file: parsed };
}

/**
 * The header an open session derived its keys from. A write that finds a different header must refuse:
 * entries sealed with the old keys would be unreadable, and its marker would no longer match.
 */
function headerOf(file: StrongholdFile): string {
	return `${file.kdf.algorithm}:${file.kdf.iterations}:${file.kdf.salt}:${file.check.iv}:${file.check.data}`;
}

/**
 * Re-read a vault a session already opened, to be called *inside* a cross-instance file lock. A
 * second instance may have committed an entry since this session's snapshot was taken, so writes build
 * on the file returned here rather than on the snapshot. A missing or replaced file is a refusal, not
 * an empty store — overwriting it with old keys would corrupt it.
 */
export async function reloadFile(
	path: string,
	opened: StrongholdFile,
): Promise<StrongholdFile | StrongholdFailure> {
	const read = await readStore(path);
	if (!read.ok) return failure(read.code, read.message);
	if (read.file === undefined || headerOf(read.file) !== headerOf(opened)) {
		return failure("corrupt", "stronghold: the vault changed on disk since open");
	}
	return read.file;
}

/**
 * Write a temporary file in the same directory, then rename: a crash mid-write leaves the previous store intact rather
 * than a truncated one that would read as `corrupt`. The `chmod` is not redundant — the mode argument applies only when
 * the temporary file is created, and the rename carries whatever mode it ended up with.
 */
export async function writeStore(path: string, file: StrongholdFile): Promise<void> {
	await mkdir(dirname(path), { recursive: true });
	const temporary = `${path}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
	try {
		await writeFile(temporary, `${JSON.stringify(file, null, "\t")}\n`, {
			mode: 0o600,
		});
		await chmod(temporary, 0o600);
		await rename(temporary, path);
	} catch (error) {
		await rm(temporary, { force: true });
		throw error;
	}
}
