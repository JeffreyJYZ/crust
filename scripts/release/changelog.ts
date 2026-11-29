/**
 * One definition of a documented version, shared by the release script and CI.
 * Three tags (0.2.26..0.2.28) shipped with no entry because neither check asked;
 * keeping the heading rule here stops the two checks from drifting apart.
 */

/** First version whose entries use the `## [x.y.z]` shape the checks require. */
export const FLOOR = "0.2.25";

export function sectionHeading(version: string): string {
	return `## [${version}]`;
}

/** Exact version, not a prefix that would also match a shorter one like 0.2.2. */
export function hasSection(text: string, version: string): boolean {
	const heading = sectionHeading(version);
	return text.split("\n").some((line) => {
		const trimmed = line.trimEnd();
		if (!trimmed.startsWith(heading)) return false;
		const rest = trimmed.slice(heading.length);
		return rest === "" || /^\s/.test(rest);
	});
}

export function missingEntry(text: string, version: string): string | undefined {
	if (hasSection(text, version)) return undefined;
	return `CHANGELOG.md has no "${sectionHeading(version)}" section — write it before tagging`;
}

/** Numeric semver compare; `a >= b`. Non-numeric parts are not expected here. */
export function atOrAbove(a: string, b: string): boolean {
	const left = a.split(".").map(Number);
	const right = b.split(".").map(Number);
	for (let i = 0; i < 3; i++) {
		const x = left[i] ?? 0;
		const y = right[i] ?? 0;
		if (x !== y) return x > y;
	}
	return true;
}

/** Only `v0.2.25`-shaped tags are release versions; `v1.2.3-rc1` is not. */
export function tagVersion(tag: string): string | undefined {
	return /^v(\d+\.\d+\.\d+)$/.exec(tag)?.[1];
}
