/**
 * argv translation and the old error strings, kept out of `index.ts` so the
 * entry point stays under the 200-line cap. Parse and dispatch stay there;
 * this file owns only the flag vocabulary and the wording cac's defaults fight.
 */

import { LEVEL_NAMES } from "@/logging/level.ts";
import { isLogLevel } from "@/logging/types.ts";
import { lastSeparateValue, MIGRATE, secondsError, SITE_CAPS, wholeNumber } from "./argv-caps.ts";
import type { CommandName } from "./commands.ts";
import type { InitOptions } from "./init.ts";
import { parseFormats } from "./package/format.ts";
import type { WrapOptions } from "./wrap.ts";

export type RawOptions = Record<string, unknown>;
export const VALUE_FLAGS = [
	"dir",
	"config",
	"entry",
	"format",
	"name",
	"icon",
	"depth",
	"maxPages",
	"maxBytes",
	"seconds",
] as const;
const SCAFFOLDS = ["react", "next", "svelte", "vue", "solid"] as const;
const STAGE_FLAGS = ["sign", "notarize", "dmg"] as const;
/** The flags only `crust wrap` takes, refused by name on every other command. */
const WRAP_FLAGS = ["name", "icon", "offline", "site"] as const;
const KNOWN = new Set<string>([
	"--",
	...VALUE_FLAGS,
	...SCAFFOLDS,
	...STAGE_FLAGS,
	// Boolean wrap flags, so they are not in VALUE_FLAGS but must still be known.
	"offline",
	"site",
	...MIGRATE.flags,
	"logLevel",
	"help",
	"h",
	"version",
	"v",
]);
const POSITIONAL_COMMANDS = new Set<string>(["init", "wrap", "dev", "build", "test", "migrate"]);

/**
 * cac/mri accumulates a repeated boolean flag into an array of `true`s. Reading
 * `raw[name] === true` alone silently drops `--sign --sign` and `--react --react`,
 * so the command reports success for work it never did. Normalise once here and
 * have both translation and validation read the same value.
 */
export function flagValue(raw: RawOptions, name: string): boolean {
	const value = raw[name];
	if (value === true) return true;
	return Array.isArray(value) && value.length > 0 && value.every((item) => item === true);
}

/** Help and version from cac's parsed keys, so a combined `-hv` is not ignored. */
export function globalFlags(
	argv: readonly string[],
	raw: RawOptions,
): { help: boolean; version: boolean } {
	const literal = (flag: string, short: string): boolean =>
		argv.includes(flag) ||
		argv.some((arg) => arg.startsWith("-") && !arg.startsWith("--") && arg.includes(short));
	return {
		help: literal("--help", "h") || flagValue(raw, "help") || flagValue(raw, "h"),
		version: literal("--version", "v") || flagValue(raw, "version") || flagValue(raw, "v"),
	};
}

/** The translated options, shared plus the command-specific fields `crust test` adds. */
export type TranslateOptions = InitOptions &
	WrapOptions & { seconds?: number; testFile?: string; check?: boolean; json?: boolean };

/** cac's parsed options into the options every handler already receives. */
export function translate(
	name: CommandName,
	positional: string | undefined,
	raw: RawOptions,
): TranslateOptions {
	const options: TranslateOptions = {
		dir: typeof raw.dir === "string" ? raw.dir : process.cwd(),
	};
	// `dir` always defaults to the current directory, so only the raw flag says whether the user
	// named one; `crust wrap` needs that to tell "scaffold here" from an explicit `--dir .`.
	if (name === "wrap" && typeof raw.dir === "string") options.dirGiven = true;
	if (typeof raw.config === "string") options.config = raw.config;
	if (typeof raw.entry === "string") options.entry = raw.entry;
	if (typeof raw.name === "string") options.name = raw.name;
	if (typeof raw.icon === "string") options.icon = raw.icon;
	if (flagValue(raw, "offline")) options.offline = true;
	if (flagValue(raw, "site")) options.site = true;
	if (name === "wrap") {
		// Validate has already refused a malformed or out-of-range value, so this cannot fall back to
		// the default on a typo: a cap the user passed is the cap the run uses.
		const number = (key: keyof typeof SITE_CAPS): number | undefined => wholeNumber(raw[key]);
		options.depth = number("depth");
		options.maxPages = number("maxPages");
		options.maxBytes = number("maxBytes");
	}
	if (name === "test") {
		// Validate has already refused a malformed value, so an unparsed reading never defaults.
		const parsedSeconds = wholeNumber(raw.seconds);
		if (parsedSeconds !== undefined) options.seconds = parsedSeconds;
	}
	if (name === "migrate") Object.assign(options, MIGRATE.parse(raw));
	if (positional !== undefined) {
		if (name === "dev" || name === "build") options.single = positional;
		else if (name === "test") options.testFile = positional;
		else if (name === "init" || name === "migrate") options.dir = positional;
		else if (name === "wrap") options.url = positional;
	}
	for (const flag of SCAFFOLDS) if (flagValue(raw, flag)) options[flag] = true;
	for (const flag of STAGE_FLAGS) if (flagValue(raw, flag)) options[flag] = true;
	if (raw.format !== undefined) {
		const values = Array.isArray(raw.format) ? raw.format.map(String) : [String(raw.format)];
		const parsed = parseFormats(values);
		if (parsed.ok) options.formats = parsed.formats;
	}
	const logLevel = Array.isArray(raw.logLevel) ? raw.logLevel.at(-1) : raw.logLevel;
	if (isLogLevel(logLevel)) options.logLevel = logLevel;
	return options;
}

/** The old error strings, in the old order. Returns the message when argv is refused. */
export function validate(
	command: CommandName,
	positionals: string[],
	raw: RawOptions,
	argv: readonly string[] = [],
): string | undefined {
	for (const key of Object.keys(raw)) {
		if (!KNOWN.has(key)) return `unknown option ${key.length > 1 ? `--${key}` : `-${key}`}`;
	}
	// `--log-level` is dev's, and its bad value is refused by name rather than falling back to the
	// default: a run at `info` because of a typo is the confusion this flag exists to remove.
	if (raw.logLevel !== undefined) {
		if (command !== "dev") return "--log-level only applies to dev";
		const value = Array.isArray(raw.logLevel) ? raw.logLevel.at(-1) : raw.logLevel;
		if (value === true) return "--log-level needs a value";
		if (!isLogLevel(value)) {
			return `unknown log level "${String(value)}", expected ${LEVEL_NAMES}`;
		}
	}
	const secondsRefusal = secondsError(command, raw.seconds, argv);
	if (secondsRefusal !== undefined) return secondsRefusal;
	const allowed = POSITIONAL_COMMANDS.has(command) ? 1 : 0;
	if (positionals.length > allowed) return `unexpected argument ${positionals[allowed]}`;
	const migrateFlag = MIGRATE.error(command, raw);
	if (migrateFlag !== undefined) return migrateFlag;
	for (const flag of VALUE_FLAGS) {
		const value = raw[flag];
		if (value === true || (Array.isArray(value) && value.some((item) => item === true))) {
			return `--${flag} needs a value`;
		}
	}
	if (command === "init" && positionals.length === 1 && typeof raw.dir === "string") {
		return "init takes one directory, pass <dir> or --dir, not both";
	}
	for (const flag of SCAFFOLDS) {
		if (flagValue(raw, flag) && command !== "init") return `--${flag} only applies to init`;
	}
	for (const flag of WRAP_FLAGS) {
		if (raw[flag] !== undefined && command !== "wrap") return `--${flag} only applies to wrap`;
	}
	for (const [key, cap] of Object.entries(SITE_CAPS)) {
		const value = raw[key];
		if (value === undefined) continue;
		if (command !== "wrap") return `${cap.flag} only applies to wrap`;
		const single = Array.isArray(value) ? value.at(-1) : value;
		if (single === true || single === undefined) return `${cap.flag} needs a value`;
		// cac coerces an empty value to 0, so the raw token is the only place it is still empty.
		if (lastSeparateValue(argv, cap.flag) === "") {
			return `${cap.flag} needs a whole number, got ""`;
		}
		const parsed = wholeNumber(value);
		if (parsed === undefined) {
			return `${cap.flag} needs a whole number, got "${String(single)}"`;
		}
		if (parsed < cap.minimum) {
			return `${cap.flag} must be at least ${cap.minimum}`;
		}
	}
	for (const flag of STAGE_FLAGS) {
		if (flagValue(raw, flag) && command !== "build") return `--${flag} only applies to build`;
	}
	if (raw.format !== undefined && command !== "package") {
		return "--format only applies to package";
	}
	if (raw.format !== undefined) {
		const values = Array.isArray(raw.format) ? raw.format.map(String) : [String(raw.format)];
		const parsed = parseFormats(values);
		if (!parsed.ok) return parsed.error;
	}
	return undefined;
}
