import { LEVEL_NAMES } from "@/logging/level.ts";
import { isLogLevel } from "@/logging/types.ts";
import { lastSeparateValue, MIGRATE, secondsError, SITE_CAPS, wholeNumber } from "./argv-caps.ts";
import { flagValue } from "./argv-global.ts";
import { stringValue, stringValueError } from "./argv-values.ts";
import type { CommandName } from "./commands.ts";
import { parseFormats } from "./package/format.ts";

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

export const SCAFFOLDS = ["react", "next", "svelte", "vue", "solid"] as const;
export const STAGE_FLAGS = ["sign", "notarize", "dmg"] as const;
export const WRAP_FLAGS = ["name", "icon", "offline", "site"] as const;
export const KNOWN = new Set<string>([
	"--",
	...VALUE_FLAGS,
	...SCAFFOLDS,
	...STAGE_FLAGS,
	"aot",
	"offline",
	"site",
	...MIGRATE.flags,
	"logLevel",
	"github",
	"help",
	"h",
	"version",
	"v",
]);

const POSITIONAL_COMMANDS = new Set<string>([
	"init",
	"wrap",
	"dev",
	"build",
	"test",
	"migrate",
	"workflow",
]);

export function validate(
	command: CommandName,
	positionals: string[],
	raw: Record<string, unknown>,
	argv: readonly string[] = [],
): string | undefined {
	for (const key of Object.keys(raw)) {
		if (!KNOWN.has(key)) return `unknown option ${key.length > 1 ? `--${key}` : `-${key}`}`;
	}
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
	const stringError = stringValueError(raw);
	if (stringError !== undefined) return stringError;
	if (command === "init" && positionals.length === 1 && stringValue(raw, "dir") !== undefined) {
		return "init takes one directory, pass <dir> or --dir, not both";
	}
	if (
		command === "workflow" &&
		positionals.length === 1 &&
		stringValue(raw, "dir") !== undefined
	) {
		return "workflow takes one directory, pass <dir> or --dir, not both";
	}
	for (const flag of SCAFFOLDS) {
		if (flagValue(raw, flag) && command !== "init") return `--${flag} only applies to init`;
	}
	if (raw.github !== undefined && command !== "init") return "--github only applies to init";
	for (const flag of WRAP_FLAGS) {
		if (raw[flag] !== undefined && command !== "wrap") return `--${flag} only applies to wrap`;
	}
	for (const [key, cap] of Object.entries(SITE_CAPS)) {
		const value = raw[key];
		if (value === undefined) continue;
		if (command !== "wrap") return `${cap.flag} only applies to wrap`;
		const single = Array.isArray(value) ? value.at(-1) : value;
		if (single === true || single === undefined) return `${cap.flag} needs a value`;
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
	if (raw.aot === false && command !== "build") return "--no-aot only applies to build";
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
