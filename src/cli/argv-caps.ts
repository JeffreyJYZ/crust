/**
 * The numeric `crust wrap` caps: the published spelling and smallest value of each, and the two
 * readings their values need. Kept out of `argv.ts` so it stays under the 200-line cap, and out of
 * `wrap.ts` because the refusal and the translated option must share one rule.
 */

/** The numeric wrap caps, their published spelling and the smallest value each accepts. */
export const SITE_CAPS = {
	depth: { flag: "--depth", minimum: 0 },
	maxPages: { flag: "--max-pages", minimum: 1 },
	maxBytes: { flag: "--max-bytes", minimum: 1 },
} as const;

/**
 * The last value of a possibly repeated numeric flag, as a whole number. cac/mri turns a bare
 * `3` into the number 3 and leaves `abc` a string, so both shapes are read here; a decimal,
 * exponent or anything else stays unparsed.
 */
export function wholeNumber(value: unknown): number | undefined {
	const single = Array.isArray(value) ? value.at(-1) : value;
	if (typeof single === "number") return Number.isInteger(single) ? single : undefined;
	return typeof single === "string" && /^\d+$/.test(single) ? Number(single) : undefined;
}

/**
 * The `--seconds` refusal for `crust test`'s whole-run deadline, in the caps'
 * own vocabulary: only `test` takes it, and a missing, empty, non-whole or
 * under-one value is refused by name rather than defaulted.
 */
export function secondsError(
	command: string,
	value: unknown,
	argv: readonly string[] = [],
): string | undefined {
	if (value === undefined) return undefined;
	if (command !== "test") return "--seconds only applies to test";
	const single = Array.isArray(value) ? value.at(-1) : value;
	if (single === true || single === undefined) return "--seconds needs a value";
	if (lastSeparateValue(argv, "--seconds") === "")
		return '--seconds needs a whole number, got ""';
	const parsed = wholeNumber(value);
	if (parsed === undefined) return `--seconds needs a whole number, got "${String(single)}"`;
	if (parsed < 1) return "--seconds must be at least 1";
	return undefined;
}

/** `crust migrate` boolean flags: `--check` reads and prints, `--json` changes the format only. */
const MIGRATE_FLAGS = ["check", "json"] as const;

export interface MigrateFlags {
	check?: boolean;
	json?: boolean;
}

/** cac accumulates a repeated boolean into an array of `true`s, so both shapes are read. */
const on = (value: unknown): boolean =>
	value === true ||
	(Array.isArray(value) && value.length > 0 && value.every((item) => item === true));

function migrateFlags(raw: Record<string, unknown>): MigrateFlags {
	const flags: MigrateFlags = {};
	for (const flag of MIGRATE_FLAGS) if (on(raw[flag])) flags[flag] = true;
	return flags;
}

/** Both flags belong to `migrate` alone; anywhere else they are refused by name. */
function migrateFlagError(command: string, raw: Record<string, unknown>): string | undefined {
	for (const flag of MIGRATE_FLAGS) {
		if (raw[flag] !== undefined && command !== "migrate")
			return `--${flag} only applies to migrate`;
	}
	return undefined;
}

/** One import for argv.ts, which is at the 200-line cap: the flags, their reader and refusal. */
export const MIGRATE = { flags: MIGRATE_FLAGS, parse: migrateFlags, error: migrateFlagError };

/** The token written after `--flag` when it was a separate argument, else undefined. */
export function lastSeparateValue(argv: readonly string[], flag: string): string | undefined {
	let found: string | undefined;
	for (let at = 0; at < argv.length; at++) if (argv[at] === flag) found = argv[at + 1];
	return found;
}
