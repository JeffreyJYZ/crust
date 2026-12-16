/**
 * The one wire format both native file panels read, and the bound they both store.
 *
 * A `bun:ffi` `cstring` argument is NUL-terminated, so a filter list cannot cross as the nested
 * structure the plugin accepts: it travels as `Name|*.txt;*.md\nImages|*.png` and each C side splits
 * it into its own API's shape, `OPENFILENAMEW.lpstrFilter`'s NUL-separated pairs on Windows, one
 * `GtkFileFilter` per group on Linux. One builder here means the two cannot drift.
 *
 * A group with no usable extension contributes nothing rather than an empty pattern: an empty pattern
 * matches every file, and a filter that matches everything is the fake success this layer removes.
 */
import type { OpenPanelOptions } from "./dialog";

/** `SHIM_DIALOG_MAX` on both platforms: more paths than this is a malformed answer, not a pick. */
export const DIALOG_MAX_PATHS = 16;

/** `SHIM_DIALOG_FILTER_MAX` on Windows, in UTF-16 code units: the width of `lpstrFilter`. */
export const DIALOG_FILTER_MAX_UNITS = 2048;

/**
 * Longest serialized spec accepted before a native pick. `filterSpec` separators become NULs in the
 * C list and the list needs a trailing empty string, so a spec this size occupies MAX - 1 units.
 * Four spare units keep every field start inside the builder's `MAX - 4` loop margin.
 */
export const DIALOG_FILTER_SPEC_MAX_UNITS = DIALOG_FILTER_MAX_UNITS - 4;

/** The separators this format uses; a name or extension with one splits into the wrong groups. */
export const FILTER_DELIMITERS = /[|;\r\n]/;

export function filterSpec(filters: OpenPanelOptions["filters"]): string {
	if (!filters || filters.length === 0) return "";
	const groups: string[] = [];
	for (const filter of filters) {
		const patterns: string[] = [];
		for (const raw of filter.extensions) {
			const ext = raw
				.trim()
				.replace(/^\*?\.?/, "")
				.toLowerCase();
			if (ext.length > 0) patterns.push(`*.${ext}`);
		}
		if (patterns.length === 0) continue;
		const name = filter.name.trim().length > 0 ? filter.name.trim() : patterns.join(", ");
		groups.push(`${name}|${[...new Set(patterns)].join(";")}`);
	}
	return groups.join("\n");
}
