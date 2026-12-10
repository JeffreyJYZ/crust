/**
 * Turn one producer file into the canonical shape. Tolerant about nesting and spelling, exact
 * about what is missing: every field it could not find is listed, and the comparator refuses
 * rather than ranking a row built on a zero it invented.
 */
import { readFile } from "node:fs/promises";
import { num, record, text } from "./fields.ts";
import type { FrameReadback, Json, SceneResult } from "./schema.ts";
import { variantsOf } from "./variants.ts";

const readbackOf = (source: Json): FrameReadback | null => {
	const raw = source.parity ?? source.frame0 ?? source.readback;
	const item = record(raw ?? source);
	const sha256 = text(item, ["sha256", "hash", "digest"]);
	const width = num(item, ["width", "w"]);
	const height = num(item, ["height", "h"]);
	const base64 = text(item, ["base64", "rgbaBase64", "data"]);
	const path = text(item, ["path", "rgbaPath", "file"]);
	if (sha256 === null || width === null || height === null) return null;
	if (base64 === null && path === null) return null;
	const format = text(item, ["format", "encoding"]) === "ppm" ? "ppm" : "raw";
	return { sha256, width, height, format, base64: base64 ?? undefined, path: path ?? undefined };
};

const loadOf = (source: Json): { start: number | null; end: number | null } => {
	const conditions = record(source.conditions);
	const start = record(conditions.start);
	const end = record(conditions.end);
	const load = record(source.load);
	return {
		start:
			num(source, ["loadStart", "load_start", "startLoad"]) ??
			num(load, ["start", "one"]) ??
			num(record(start.load), ["one", "load1"]) ??
			num(start, ["one"]),
		end:
			num(source, ["loadEnd", "load_end", "endLoad"]) ??
			num(load, ["end", "one"]) ??
			num(record(end.load), ["one", "load1"]) ??
			num(end, ["one"]),
	};
};

export function normalizeScene(raw: unknown, file: string): SceneResult {
	const source = record(raw);
	const missing: string[] = [];
	const load = loadOf(source);
	if (load.start === null) missing.push("load.start");
	if (load.end === null) missing.push("load.end");
	const loadPeak =
		load.start === null || load.end === null ? null : Math.max(load.start, load.end);
	return {
		stack: text(source, ["stack", "backend", "name"]) ?? "unknown",
		file,
		loadStart: load.start,
		loadEnd: load.end,
		contaminated: loadPeak !== null && loadPeak > 2,
		variants: variantsOf(source),
		parity: readbackOf(source),
		readbackKind: text(source, ["readbackKind", "readbackKindName", "surface"]),
		completion: text(source, ["completion", "completionMode", "sync"]),
		latencyKind: text(source, ["latencyKind", "latencyMode", "latencyDefinition"]),
		missing,
	};
}

export async function loadSceneFile(path: string): Promise<SceneResult> {
	return normalizeScene(JSON.parse(await readFile(path, "utf8")), path);
}
