/**
 * Repeated boolean normalisation and global flag detection, kept out of argv.ts so it stays
 * under the 200-line cap. Translation and validation read the same normalised value.
 */

export function flagValue(raw: Record<string, unknown>, name: string): boolean {
	const value = raw[name];
	if (value === true) return true;
	return Array.isArray(value) && value.length > 0 && value.every((item) => item === true);
}

/** A literal `--` ends crust's option scan: tokens after it belong to the app, not to help. */
function beforeSeparator(argv: readonly string[]): readonly string[] {
	const at = argv.indexOf("--");
	return at === -1 ? argv : argv.slice(0, at);
}

/** Help and version from cac's parsed keys, so a combined `-hv` is not ignored. */
export function globalFlags(
	argv: readonly string[],
	raw: Record<string, unknown>,
): { help: boolean; version: boolean } {
	const head = beforeSeparator(argv);
	const literal = (flag: string, short: string): boolean =>
		head.includes(flag) ||
		head.some((arg) => arg.startsWith("-") && !arg.startsWith("--") && arg.includes(short));
	return {
		help: literal("--help", "h") || flagValue(raw, "help") || flagValue(raw, "h"),
		version: literal("--version", "v") || flagValue(raw, "version") || flagValue(raw, "v"),
	};
}
