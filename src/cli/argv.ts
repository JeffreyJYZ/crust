/**
 * argv translation and the old error strings, kept out of `index.ts` so the
 * entry point stays under the 200-line cap. Parse and dispatch stay there;
 * this file owns only the flag vocabulary and the wording cac's defaults fight.
 */

import { flagValue } from "./argv-global.ts";
import { stringValue } from "./argv-values.ts";
import type { CommandName } from "./commands.ts";
import type { InitOptions } from "./init.ts";
import type { WrapOptions } from "./wrap.ts";
import { MIGRATE, SITE_CAPS, wholeNumber } from "./argv-caps.ts";
import { isLogLevel } from "@/logging/types.ts";
import { parseFormats } from "./package/format.ts";
import { SCAFFOLDS, STAGE_FLAGS, VALUE_FLAGS, validate } from "./argv-validate.ts";

export { flagValue, globalFlags } from "./argv-global.ts";
export { VALUE_FLAGS, validate } from "./argv-validate.ts";
export type RawOptions = Record<string, unknown>;

const MIGRATE_FLAGS = MIGRATE.flags;

export type TranslateOptions = InitOptions &
	WrapOptions & {
		seconds?: number;
		testFile?: string;
		check?: boolean;
		json?: boolean;
		noAot?: boolean;
	};

export function translate(
	name: CommandName,
	positional: string | undefined,
	raw: RawOptions,
): TranslateOptions {
	const options: TranslateOptions = {
		dir: stringValue(raw, "dir") ?? process.cwd(),
	};
	if (name === "wrap" && stringValue(raw, "dir") !== undefined) options.dirGiven = true;
	for (const flag of ["config", "entry", "name", "icon"] as const) {
		const value = stringValue(raw, flag);
		if (value !== undefined) options[flag] = value;
	}
	if (flagValue(raw, "offline")) options.offline = true;
	if (flagValue(raw, "site")) options.site = true;
	if (name === "wrap") {
		const number = (key: keyof typeof SITE_CAPS): number | undefined => wholeNumber(raw[key]);
		options.depth = number("depth");
		options.maxPages = number("maxPages");
		options.maxBytes = number("maxBytes");
	}
	if (name === "test") {
		const parsedSeconds = wholeNumber(raw.seconds);
		if (parsedSeconds !== undefined) options.seconds = parsedSeconds;
	}
	if (name === "migrate") Object.assign(options, MIGRATE.parse(raw));
	if (positional !== undefined) {
		if (name === "dev" || name === "build") options.single = positional;
		else if (name === "test") options.testFile = positional;
		else if (name === "init" || name === "migrate" || name === "workflow")
			options.dir = positional;
		else if (name === "wrap") options.url = positional;
	}
	for (const flag of SCAFFOLDS) if (flagValue(raw, flag)) options[flag] = true;
	for (const flag of STAGE_FLAGS) if (flagValue(raw, flag)) options[flag] = true;
	if (raw.aot === false) options.noAot = true;
	if (raw.format !== undefined) {
		const values = Array.isArray(raw.format) ? raw.format.map(String) : [String(raw.format)];
		const parsed = parseFormats(values);
		if (parsed.ok) options.formats = parsed.formats;
	}
	const logLevel = Array.isArray(raw.logLevel) ? raw.logLevel.at(-1) : raw.logLevel;
	if (isLogLevel(logLevel)) options.logLevel = logLevel;
	if (flagValue(raw, "github")) options.github = true;
	return options;
}
