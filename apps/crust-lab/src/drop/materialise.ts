import type { DropFile } from "./types";
import { escapeReason } from "./paths";

export interface FsPort {
	mkdir(path: string): Promise<void>;
	write(path: string, bytes: Uint8Array): Promise<void>;
	read?(path: string): Promise<Uint8Array>;
	remove?(path: string, recursive?: boolean): Promise<void>;
}

export async function materialise(files: DropFile[], destRoot: string, fs: FsPort): Promise<string[]> {
	const written: string[] = [];
	for (const f of files) {
		const reason = escapeReason(f.relPath);
		if (reason) throw new Error(`unsafe path: ${reason} (${f.relPath})`);
		const target = `${destRoot}/${f.relPath}`;
		const parts = f.relPath.split("/");
		if (parts.length > 1) {
			await fs.mkdir(`${destRoot}/${parts.slice(0, -1).join("/")}`);
		}
		await fs.write(target, f.bytes);
		written.push(target);
	}
	return written;
}