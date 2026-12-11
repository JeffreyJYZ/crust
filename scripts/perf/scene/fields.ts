/**
 * Field readers shared by the normaliser. Each tolerates the spellings a producer might use and
 * returns `null` when nothing matches, so a missing value is named rather than invented.
 */
import type { Json } from "./schema.ts";

export const record = (value: unknown): Json =>
	typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : {};

export const pick = (source: Json, keys: readonly string[]): unknown => {
	for (const key of keys)
		if (source[key] !== undefined && source[key] !== null) return source[key];
	return undefined;
};

export const num = (source: Json, keys: readonly string[]): number | null => {
	let value = pick(source, keys);
	if (typeof value === "string" && value.trim() !== "") value = Number(value);
	return typeof value === "number" && Number.isFinite(value) ? value : null;
};

export const text = (source: Json, keys: readonly string[]): string | null => {
	const value = pick(source, keys);
	return typeof value === "string" && value !== "" ? value : null;
};

export const bool = (source: Json, keys: readonly string[]): boolean | null => {
	const value = pick(source, keys);
	if (typeof value === "boolean") return value;
	if (typeof value === "string") {
		if (/^(true|half|rgba16f|rgba16float|half-float)$/i.test(value)) return true;
		if (/^(false|rgba8|8bit|fallback)$/i.test(value)) return false;
	}
	return null;
};

/** Bloom target naming: the spec's two legal values, in either spelling. */
export const bloomHalfFloat = (source: Json): boolean | null => {
	const direct = bool(source, ["halfFloat", "half_float", "halfFloatBloom", "rgba16Float"]);
	if (direct !== null) return direct;
	const target = text(source, ["bloomTarget", "bloom_target", "bloomFormat"]);
	if (target === null) return null;
	if (/16f|half/i.test(target)) return true;
	if (/8/i.test(target)) return false;
	return null;
};
