export interface DropFile {
	relPath: string;
	bytes: Uint8Array;
}

export interface SkippedEntry {
	path: string;
	reason: string;
}

export interface DropResult {
	files: DropFile[];
	skipped: SkippedEntry[];
	fileCount: number;
	byteCount: number;
}

export interface FsEntryLike {
	isFile: boolean;
	isDirectory: boolean;
	name: string;
}

export interface FsFileEntryLike extends FsEntryLike {
	isFile: true;
	file: (cb: (f: { size: number; arrayBuffer: () => Promise<ArrayBuffer> }) => void, err?: (e: unknown) => void) => void;
}

export interface FsDirEntryLike extends FsEntryLike {
	isDirectory: true;
	createReader: () => {
		readEntries: (cb: (entries: FsEntryLike[]) => void, err?: (e: unknown) => void) => void;
	};
}