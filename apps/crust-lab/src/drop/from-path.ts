import type { DropFile, DropResult, SkippedEntry } from "./types";
import { isSkipDir, isSafeRelPath } from "./paths";

/** One directory entry as the bridge's `fs.list` answers it. */
export interface PathListEntry {
	name: string;
	directory: boolean;
}

/** The least a path reader needs: a listing and a binary read. */
export interface PathPort {
	list(path: string): Promise<PathListEntry[]>;
	read(path: string): Promise<Uint8Array>;
}

const MAX_FILES = 2000;
const MAX_BYTES = 200 * 1024 * 1024;

/**
 * Read a project directory into the same DropResult a webkit drop produces, so
 * a path-based source (the folder picker, the dev seam) feeds the pipeline
 * exactly like a dropped one. Directory names are skipped by the same list.
 */
export async function readPathTree(root: string, port: PathPort): Promise<DropResult> {
	const files: DropFile[] = [];
	const skipped: SkippedEntry[] = [];
	let byteCount = 0;

	async function walk(dir: string, prefix: string): Promise<void> {
		for (const entry of await port.list(dir)) {
			const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
			if (!isSafeRelPath(rel)) {
				skipped.push({ path: rel, reason: "unsafe name" });
				continue;
			}
			if (entry.directory) {
				if (isSkipDir(entry.name)) {
					skipped.push({ path: rel, reason: "skipped directory" });
					continue;
				}
				await walk(`${dir}/${entry.name}`, rel);
				continue;
			}
			if (files.length >= MAX_FILES) {
				skipped.push({ path: rel, reason: "file cap reached" });
				continue;
			}
			const bytes = await port.read(`${dir}/${entry.name}`);
			if (byteCount + bytes.byteLength > MAX_BYTES) {
				skipped.push({ path: rel, reason: "byte cap reached" });
				continue;
			}
			files.push({ relPath: rel, bytes });
			byteCount += bytes.byteLength;
		}
	}

	await walk(root, "");
	return { files, skipped, fileCount: files.length, byteCount };
}
