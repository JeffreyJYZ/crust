/**
 * Provenance gate. Metal fixed dropped colour channels and a broken bloom blur uniform after the
 * first sweep series, so an artifact written before that fix describes a different scene. It is
 * excluded from the medians, never ranked, and never treated as "close enough".
 */
export const METAL_FIX_AT = Date.parse("2026-12-10T13:50:00.000Z");

export const iso = (at: number | null): string =>
	at === null || !Number.isFinite(at)
		? "unknown"
		: new Date(at).toISOString().replace(".000Z", "Z");

/** Why an artifact cannot be ranked, or `null` when it is post-fix and provable. */
export function staleReason(at: number | null, label: string): string | null {
	if (at === null || !Number.isFinite(at)) {
		return `${label} carries no run time, so freshness after the bloom fixes cannot be established`;
	}
	if (at < METAL_FIX_AT) {
		return `${label} ran ${iso(at)}, before the bloom fixes at ${iso(METAL_FIX_AT)}`;
	}
	return null;
}
