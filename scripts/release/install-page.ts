/**
 * The install page's numbers are measurements, not claims: what `bunx` answered for a
 * tag on a fresh cache. Printing a note is how the page fell three tags behind, so a
 * release now measures the tag and rewrites the page. Only version tokens move — every
 * other byte of the page is left alone.
 */
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REPO = new URL("../..", import.meta.url).pathname.replace(/\/$/, "");

export const INSTALL_PAGE = "site/app/docs/start/install/page.mdx";
export const crustSpec = (tag: string): string => `github:JeffreyJYZ/crust#${tag}`;

/** Every version token the page carries: git-ref pins and shell-comment echoes. */
export function versionTokens(text: string): string[] {
	return text.match(/#v\d+\.\d+\.\d+|#[ \t]+\d+\.\d+\.\d+/g) ?? [];
}

/** Replace only `#v<version>` pins and `# <version>` echoes; prose is untouched. */
export function rewriteInstallPage(text: string, version: string): string {
	return (
		text
			.replace(/#v\d+\.\d+\.\d+/g, `#v${version}`)
			// A function replacement: `$1` plus a digit would read as capture group 10.
			.replace(/#([ \t]+)\d+\.\d+\.\d+/g, (_match, space: string) => `#${space}${version}`)
	);
}

export type Runner = (cmd: string[], cwd: string, env: Record<string, string>) => Promise<string>;

/** The two values the page claims, measured from the tag itself. */
export interface MeasuredTag {
	version: string;
	pin: string;
}

/**
 * Run the same commands the page documents, in a fresh `BUN_INSTALL` so a cached answer
 * cannot stand in for this tag. Throw when either answer disagrees with the tag: a page
 * must never claim a version or pin that bunx did not actually produce. `run` is injected
 * so the guard is testable without a download.
 */
export async function measureInstallTag(
	tag: string,
	version: string,
	run: Runner,
): Promise<MeasuredTag> {
	const base = mkdtempSync(join(tmpdir(), "crust-measure-"));
	try {
		const env = { BUN_INSTALL: join(base, "bun-install") };
		const spec = crustSpec(tag);

		const answered = (await run(["bunx", spec, "--version"], base, env)).trim();
		const printed = answered
			.split("\n")
			.map((line) => line.trim())
			.find((line) => /^\d+\.\d+\.\d+$/.test(line));
		if (printed !== version) {
			throw new Error(
				`${spec} --version answered ${printed ?? "(nothing)"}, expected ${version}; install page not rewritten`,
			);
		}

		const cwd = join(base, "init");
		mkdirSync(cwd);
		await run(["bunx", spec, "init", "my-app"], cwd, env);
		const pkg = (await Bun.file(join(cwd, "my-app", "package.json")).json()) as {
			dependencies?: Record<string, string>;
		};
		const pin = pkg.dependencies?.crust ?? "";
		if (pin !== spec) {
			throw new Error(
				`${spec} init pinned ${pin || "(nothing)"}, expected ${spec}; install page not rewritten`,
			);
		}
		return { version: printed, pin };
	} finally {
		rmSync(base, { recursive: true, force: true });
	}
}

/**
 * Measure the tag, rewrite the page's tokens, and write only when something moved.
 * The token lists in the result make the release log show exactly what changed.
 */
export async function refreshInstallPage(
	tag: string,
	version: string,
	run: Runner,
	note: (detail: string) => void,
): Promise<{ changed: boolean; before: string[]; after: string[] }> {
	const measured = await measureInstallTag(tag, version, run);
	const path = join(REPO, INSTALL_PAGE);
	const before = await Bun.file(path).text();
	const after = rewriteInstallPage(before, measured.version);
	if (after === before) {
		note(`already current at ${version}; no page write`);
		return { changed: false, before: versionTokens(before), after: versionTokens(after) };
	}
	await Bun.write(path, after);
	note(`${versionTokens(before).join(", ")} -> ${versionTokens(after).join(", ")}`);
	return { changed: true, before: versionTokens(before), after: versionTokens(after) };
}
