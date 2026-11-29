#!/usr/bin/env bun
/**
 * After-the-fact proof that a published version is documented. The release gate asks
 * about the *next* version before tagging; this asks about every version already tagged
 * plus the one in package.json, so a tag made by hand or by an older release script
 * cannot sit undocumented with CI green.
 *
 * Offline by design: `git tag --list` and CHANGELOG.md only, no network and no GitHub API.
 */
import { atOrAbove, FLOOR, hasSection, sectionHeading, tagVersion } from "./release/changelog.ts";

export interface Missing {
	version: string;
	sources: string[];
}

export interface Result {
	missing: Missing[];
	count: number;
}

function byVersion(a: string, b: string): number {
	const left = a.split(".").map(Number);
	const right = b.split(".").map(Number);
	for (let i = 0; i < 3; i++) {
		const x = left[i] ?? 0;
		const y = right[i] ?? 0;
		if (x !== y) return x - y;
	}
	return 0;
}

/** `current` is package.json's version; `tags` are the raw `git tag --list` lines. */
export function checkChangelog(text: string, tags: string[], current: string): Result {
	const sources = new Map<string, string[]>();
	const add = (version: string, source: string): void => {
		const heading = sectionHeading(version);
		const from = sources.get(heading) ?? [];
		from.push(source);
		sources.set(heading, from);
	};

	if (!hasSection(text, current)) add(current, "package.json");

	const versions = [...new Set(tags.map(tagVersion).filter((v): v is string => v !== undefined))]
		.filter((v) => atOrAbove(v, FLOOR))
		.sort(byVersion);
	for (const version of versions) {
		if (!hasSection(text, version)) add(version, `tag v${version}`);
	}

	return {
		missing: [...sources].map(([version, from]) => ({ version, sources: from })),
		count: versions.length,
	};
}

async function main(): Promise<number> {
	const root = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
	const text = await Bun.file(`${root}/CHANGELOG.md`).text();
	const manifest = (await Bun.file(`${root}/package.json`).json()) as { version: string };
	const proc = Bun.spawn(["git", "tag", "--list", "v*"], {
		cwd: root,
		stdout: "pipe",
		stderr: "pipe",
	});
	const [out, err, code] = await Promise.all([
		new Response(proc.stdout).text(),
		new Response(proc.stderr).text(),
		proc.exited,
	]);
	if (code !== 0) {
		console.log(`check:changelog  FAIL  git tag --list exited ${code}: ${err.trim()}`);
		return 1;
	}

	const { missing, count } = checkChangelog(
		text,
		out.split("\n").filter((line) => line.length > 0),
		manifest.version,
	);
	if (missing.length === 0) {
		console.log(`check:changelog  PASS  ${count} tags documented`);
		return 0;
	}
	console.log(`check:changelog  FAIL  ${missing.length} undocumented version(s)`);
	for (const { version, sources } of missing) {
		console.log(`  ${version} (${sources.join(", ")})`);
	}
	return 1;
}

if (import.meta.main) process.exit(await main());
