/**
 * String-valued flags and post-separator positionals, kept out of argv.ts so it stays under
 * the 200-line cap. Validation and translation read the same rules.
 */

/** The flags whose value must be a string, once a repeated flag is reduced to its last value. */
export const STRING_VALUE_FLAGS = ["dir", "config", "entry", "name", "icon"] as const;

/** cac/mri turns a repeated value flag into an array; both shapes reduce to the final string. */
export function stringValue(raw: Record<string, unknown>, name: string): string | undefined {
	const value = raw[name];
	const last = Array.isArray(value) ? value.at(-1) : value;
	return typeof last === "string" ? last : undefined;
}

/**
 * A numeric or boolean value from cac must not silently become the current directory: refuse it
 * by name. An array of strings is a repeated flag and keeps its last value.
 */
export function stringValueError(raw: Record<string, unknown>): string | undefined {
	for (const flag of STRING_VALUE_FLAGS) {
		const value = raw[flag];
		if (value === undefined) continue;
		const last = Array.isArray(value) ? value.at(-1) : value;
		if (typeof last !== "string") return `--${flag} needs a string value`;
	}
	return undefined;
}

/** Positionals from cac, then those it left under `--`, in the order the user typed them. */
export function allPositionals(args: readonly string[], raw: Record<string, unknown>): string[] {
	const after = raw["--"];
	return [...args, ...(Array.isArray(after) ? after.map(String) : [])];
}
