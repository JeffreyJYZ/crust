/**
 * The single home for help wording. `index.ts` registers these strings with cac
 * (command descriptions, option descriptions and examples) and lets cac render
 * both help screens; nothing here slices a prose block any more.
 */

import type { CommandName } from "./commands.ts";

/** Leads the first example; cac itself prints only the bare command name above. */
export const TAGLINE = "crust, a Bun-native desktop app framework. No Rust. Just crust.";

/**
 * Genuine invocations. Each trailing comment is that command's precise usage:
 * it keeps the contract's pinned lowercase `usage:` string without printing a
 * second, lowercase Usage section (cac already renders the canonical one).
 */
export const BASIC_EXAMPLES =
	`${TAGLINE}\n\n` +
	"  $ crust init my-app    # usage: crust init <dir>\n" +
	"  $ crust wrap https://news.ycombinator.com --name hn  # usage: crust wrap <url> [--name <name>] [--icon <file>] [--dir <dir>] [--offline] [--site] [--depth <n>] [--max-pages <n>] [--max-bytes <n>]\n" +
	"  $ crust wrap https://news.ycombinator.com --name hn --offline  # bundle it; no network\n" +
	"  $ crust wrap https://docs.example.com --name docs --site  # crawl depth 1, 50 pages\n" +
	"  $ crust dev            # usage: crust dev [file]\n" +
	"  $ crust build          # usage: crust build [file]\n" +
	"  $ crust test           # usage: crust test [file] [--seconds <n>] [--dir <dir>] [--config <file>] [--entry <file>]\n" +
	// `perf` owns its argv and help, so it is not a cac command. It still belongs in the
	// global example list, otherwise a reader cannot discover the profiler from `--help`.
	"  $ crust perf record --app . --seconds 10 --out perf.json  # profile the app";

/** The one-line descriptions registered with cac, keyed by the command table. */
export const COMMAND_DESCRIPTIONS: Record<CommandName, string> = {
	init: "scaffold an app in an empty directory",
	wrap: "scaffold an app that shows one web page",
	dev: "watch the backend, restart on change, follow the frontend URL",
	build: "compile the binary and assemble X.app; --sign --notarize --dmg release it",
	package:
		"build release artefacts; --format defaults to this host's own format (dmg, appimage or nsis)",
	doctor: "report why the app did not open",
	test: "run a test file against the dev runtime; evidence kept, focus restored",
	migrate:
		"read an Electron project and report what maps, what needs a shim, what must be rewritten",
	workflow: "write the GitHub release workflow into an existing app",
};

/** Option descriptions registered with cac and printed by the full help. */
export const OPTION_DESCRIPTIONS = {
	dir: "project directory (default: current directory)",
	config: "config file, relative to --dir",
	entry: "backend entry, relative to --dir (default: src/main.ts, then main.ts)",
	format: "package only: the host's own format (dmg, appimage or nsis); another platform's is a usage error",
	sign: "build only: Developer ID sign the app (needs CRUST_SIGNING_IDENTITY)",
	notarize: "build only: notarize and staple the signed app (requires --sign)",
	dmg: "build only: build a disk image from the signed app (macOS)",
	noAot: "build only: compile without AOT, a JIT binary with no type gate",
	react: "init only: copy the React + Vite template",
	next: "init only: copy the Next.js template (static export)",
	svelte: "init only: copy the Svelte + Vite template",
	vue: "init only: copy the Vue + Vite template",
	solid: "init only: copy the Solid + Vite template",
	github: "init only: also write the GitHub release workflow",
	name: "wrap only: app and directory name (default: page title, then host)",
	icon: "wrap only: a local PNG at least 1024x1024 for app.icon",
	offline: "wrap only: bundle the page and its assets; the app loads no network",
	site: "wrap only: crawl the site; implies --offline and sets browser.spaFallback",
	depth: "wrap only: link levels below the entry page (default: 1)",
	maxPages: "wrap only: pages to bundle before the rest are skipped (default: 50)",
	maxBytes: "wrap only: bytes of pages and assets together (default: 67108864)",
	seconds: "test only: whole-run deadline in seconds (default: 120)",
} as const;

/**
 * `crust dev --log-level`, registered by `index.ts` itself: cac camel-cases the raw key to
 * `logLevel`, so it cannot ride the loop that names each option from its description key.
 */
export const LOG_LEVEL_DESCRIPTION =
	"dev only: trace, debug, info, warn or error (default: info); sets CRUST_LOG for the runtime";

/** Leading newline survives cac's "\n" example join as a blank separator. */
export const NOTARIZE_CREDENTIALS = `\nnotarize credentials come from the environment, never from argv:
  CRUST_SIGNING_IDENTITY      "Developer ID Application: Name (TEAMID)"
  CRUST_NOTARY_PROFILE        a notarytool store-credentials profile, or
  CRUST_NOTARY_APPLE_ID       an Apple ID with CRUST_NOTARY_PASSWORD and
  CRUST_NOTARY_TEAM_ID        the team id it belongs to`;

/** Leading newline survives cac's "\n" example join as a blank separator. */
export const PUBLISHED_LIMITS =
	"\nThe published limits: ~64 MiB per app (AOT plus --trim; Bun still ships its runtime), " +
	"macOS arm64 or x64, and an ad-hoc signature that Gatekeeper refuses on other machines; " +
	"use `crust build --sign --notarize --dmg` with a Developer ID for release.";

/** One-line description for `perf` in the top-level Commands list. */
export const PERF_COMMAND_DESCRIPTION = "record perf samples and diff them";

/** The slice of a cac help section this callback rewrites. */
export interface HelpSectionLike {
	title?: string;
	body: string;
}

/**
 * Adds `perf` to cac's rendered Commands list without registering it as a cac
 * command: `index.ts` dispatches `perf` before cac parsing (it owns its argv
 * and help), so a display-only section rewrite is the whole change. Sections
 * without a Commands list (every subcommand's help) pass through untouched.
 */
export function withPerfCommand(sections: HelpSectionLike[]): HelpSectionLike[] {
	return sections.map((section) => {
		if (section.title === "Commands" && !/(^|\n) {2}perf(\s|$)/.test(section.body)) {
			const width = Math.max(
				0,
				...section.body.split("\n").map((line) => line.trim().split(/\s+/)[0]?.length ?? 0),
			);
			return {
				...section,
				body: `${section.body}\n  ${"perf".padEnd(width)}  ${PERF_COMMAND_DESCRIPTION}`,
			};
		}
		if (section.title?.startsWith("For more info") && !section.body.includes("crust perf")) {
			return { ...section, body: `${section.body}\n  $ crust perf --help` };
		}
		return section;
	});
}
