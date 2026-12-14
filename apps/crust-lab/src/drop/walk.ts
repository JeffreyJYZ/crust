import type { DropFile, DropResult, FsDirEntryLike, FsEntryLike, FsFileEntryLike, SkippedEntry } from "./types";
import { isSkipDir } from "./paths";

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_FILES = 2000;
const MAX_BYTES = 200 * 1024 * 1024;

function readEntries(reader: { readEntries: (cb: (e: FsEntryLike[]) => void, err?: (e: unknown) => void) => void }): Promise<FsEntryLike[]> {
	return new Promise((resolve, reject) => {
		reader.readEntries((entries) => resolve(entries), (err) => reject(err));
	});
}

function readFile(entry: FsFileEntryLike): Promise<{ bytes: Uint8Array; size: number } | null> {
	return new Promise((resolve) => {
		entry.file(
			async (file) => {
				if (file.size > MAX_FILE_BYTES) {
					resolve(null);
					return;
				}
				const buf = await file.arrayBuffer();
				resolve({ bytes: new Uint8Array(buf), size: file.size });
			},
			() => resolve(null),
		);
	});
}

export async function readDrop(root: FsDirEntryLike): Promise<DropResult> {
	const files: DropFile[] = [];
	const skipped: SkippedEntry[] = [];
	let byteCount = 0;
	let fileCount = 0;

	async function walk(dir: FsDirEntryLike, prefix: string): Promise<void> {
		const entries = await readEntries(dir.createReader());
		for (const entry of entries) {
			const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
			if (entry.isDirectory) {
				if (isSkipDir(entry.name)) {
					skipped.push({ path: rel, reason: "skipped directory" });
					continue;
				}
				await walk(entry as FsDirEntryLike, rel);
				continue;
			}
			if (!entry.isFile) continue;
			if (fileCount >= MAX_FILES) {
				skipped.push({ path: rel, reason: "file cap reached" });
				continue;
			}
			const result = await readFile(entry as FsFileEntryLike);
			if (result === null) {
				skipped.push({ path: rel, reason: "over 2 MiB or unreadable" });
				continue;
			}
			if (byteCount + result.size > MAX_BYTES) {
				skipped.push({ path: rel, reason: "byte cap reached" });
				continue;
			}
			files.push({ relPath: rel, bytes: result.bytes });
			fileCount += 1;
			byteCount += result.size;
		}
	}

	await walk(root, "");
	return { files, skipped, fileCount, byteCount };
}