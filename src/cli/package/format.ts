/**
 * `--format` values and their defaults. Parsing lives here so a bad value is a
 * usage error before any builder runs, and a repeated format is built once.
 */

export const FORMATS = ["dmg", "appimage", "nsis"] as const;
export type PackageFormat = (typeof FORMATS)[number];

export type FormatParse = { ok: true; formats: PackageFormat[] } | { ok: false; error: string };

export function isFormat(value: string): value is PackageFormat {
	return (FORMATS as readonly string[]).includes(value);
}

/**
 * The artefact each host can actually pack. A macOS host has the `.app` bundle dmg needs, an
 * AppImage needs the ELF `crust build` leaves on Linux, and NSIS is proved on Windows. Packing a
 * foreign format only looks successful: the payload is the local platform's binary and fails to
 * exec on the target, so refuse it here instead of shipping a broken artefact.
 */
export function hostFormat(platform: string = process.platform): PackageFormat | undefined {
	if (platform === "darwin") return "dmg";
	if (platform === "linux") return "appimage";
	if (platform === "win32") return "nsis";
	return undefined;
}

function hostError(platform: string, value?: string): string {
	const canBuild = hostFormat(platform);
	const host = canBuild
		? `this host can build ${canBuild}`
		: `no format is known for ${platform}`;
	return value === undefined ? host : `format "${value}" cannot be built on ${platform}, ${host}`;
}

/** No flag means the host's own format; an explicit foreign format is a usage error. */
export function parseFormats(values: string[], platform: string = process.platform): FormatParse {
	if (values.length === 0) {
		const format = hostFormat(platform);
		return format === undefined
			? { ok: false, error: hostError(platform) }
			: { ok: true, formats: [format] };
	}

	const formats: PackageFormat[] = [];
	for (const value of values) {
		if (!isFormat(value)) {
			return {
				ok: false,
				error: `unknown format "${value}", expected ${FORMATS.join(" | ")}`,
			};
		}
		if (value !== hostFormat(platform)) return { ok: false, error: hostError(platform, value) };
		if (!formats.includes(value)) formats.push(value);
	}
	return { ok: true, formats };
}
