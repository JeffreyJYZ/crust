/**
 * Parity: render `batched` frame 0, read the composite target back as top-down RGBA, hash it twice.
 * The page hashes the bytes it posts; Bun hashes the file it received. A mismatch between the two
 * means the transport mangled the image, so both are reported and compared before the hash is
 * offered to the comparison lane.
 */
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { encodePng, downsample } from "./png.ts";
import type { SceneBoot } from "./boot.ts";

export interface ParityResult {
	hash: string | null;
	pageHash: string | null;
	diskHash: string | null;
	bytes: number | null;
	expectedBytes: number;
	width: number;
	height: number;
	pngPath: string;
	pngBytes: number | null;
	failure: string | null;
}

const EXPECTED_BYTES = 3600 * 2560 * 4;

export async function runParity(
	boot: SceneBoot,
	frame0Path: string,
	pngPath: string,
	deadlineMs: number,
): Promise<ParityResult> {
	const empty: ParityResult = {
		hash: null,
		pageHash: null,
		diskHash: null,
		bytes: null,
		expectedBytes: EXPECTED_BYTES,
		width: 3600,
		height: 2560,
		pngPath,
		pngBytes: null,
		failure: null,
	};
	const expected = boot.results().length + 2;
	const reply = JSON.parse(await boot.evaluate("window.__scene.parity()")) as {
		ok: boolean;
		reason?: string;
	};
	if (reply.ok !== true)
		return { ...empty, failure: reply.reason ?? "parity refused" };
	const incoming = (await boot.waitFor(expected, deadlineMs)) as {
		mode: string;
		row: { bytes?: number; hash?: string; width?: number; height?: number };
	}[];
	const posted = incoming.filter((item) => item.mode === "parity").pop();
	if (posted === undefined) return { ...empty, failure: "no parity result" };
	const pageHash = typeof posted.row.hash === "string" ? posted.row.hash : null;
	const file = new Uint8Array(await readFile(frame0Path));
	const diskHash = createHash("sha256").update(file).digest("hex");
	const failure =
		file.length !== EXPECTED_BYTES
			? `frame 0 is ${file.length} bytes, expected ${EXPECTED_BYTES}`
			: pageHash !== null && pageHash !== diskHash
				? "page hash and disk hash disagree"
				: null;
	let pngBytes: number | null = null;
	if (failure === null) {
		const image = encodePng(downsample(file, 3600, 2560, 4));
		await writeFile(pngPath, image);
		pngBytes = image.length;
	}
	return {
		hash: failure === null ? diskHash : null,
		pageHash,
		diskHash,
		bytes: file.length,
		expectedBytes: EXPECTED_BYTES,
		width: 3600,
		height: 2560,
		pngPath,
		pngBytes,
		failure,
	};
}
