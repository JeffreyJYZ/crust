/**
 * `crust wrap <url>`, scaffold an app that shows one web page.
 *
 * The whole command is one page read plus one template copy. It writes a directory that
 * `crust build` turns into an app with no further edits, which is the promise the command
 * exists to keep: the config's `browser.origins` entry is reduced to scheme, host and port,
 * the capability table names every action the chrome page calls, and an icon is only
 * written when it is large enough for `pngToIcns` to accept.
 *
 * A failed page read is not a failed scaffold. The host becomes the name, no icon is
 * written, and the reason is printed, a user who is offline still gets an app.
 */

import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { requireEmpty, isEmptyDirectory } from "./init.ts";
import { nameTokens, templateAssets, writeTemplate } from "./scaffold.ts";
import type { CliOptions } from "./util.ts";
import { fail, line } from "./util.ts";
import { actionsOf, grantNames, renderCapabilities } from "./wrap-actions.ts";
import { bundlePage } from "./wrap-bundle.ts";
import { BUNDLE_PAGE_BYTE_CAP, SITE_DIR } from "./wrap-bundle-fetch.ts";
import { wrapTarget } from "./wrap-target.ts";
import { nameRefusal, parseWrappedUrl, scaffoldName } from "./wrap-url.ts";
import { readIcon } from "./wrap-icon.ts";
import { PAGE_BYTE_CAP, readPage } from "./wrap-page.ts";
import { pngDimensions } from "./wrap-png.ts";

/** `crust wrap` options: the shared CLI options plus the two the command adds. */
export interface WrapOptions extends CliOptions {
	/** The page to wrap, as the positional. */
	url?: string;
	/** `--dir` was passed, which keeps it explicit even when it names the current directory. */
	dirGiven?: boolean;
	/** `--name`: the app and directory name. Defaults to the page title, then the host. */
	name?: string;
	/** `--icon`: a local icon file to use instead of the page's own. */
	icon?: string;
	/** `--offline`: bundle the page and its same-origin assets instead of loading the remote URL. */
	offline?: boolean;
}

/** The icon file written into the scaffold, and the config line that names it. */
const ICON_FILE = "icon.png";

/**
 * `crust wrap <url> [--name <name>] [--icon <file>] [--dir <dir>] [--offline]`, write an app
 * that loads one page.
 *
 * A bare host is accepted as `https://`; every other scheme must be `http:` or `https:`,
 * and the refusal names both. `--name` is refused when it contains a path separator rather
 * than sanitised, because the name is the directory and the bundle name a user sees.
 */
export async function wrap(options: WrapOptions): Promise<number> {
	const parsed = parseWrappedUrl(options.url ?? "");
	if (!parsed.ok) return fail("wrap", parsed.message);
	const { url, origin, host } = parsed.value;

	const refused = options.name === undefined ? undefined : nameRefusal(options.name);
	if (refused !== undefined) return fail("wrap", refused);

	const here = resolve(".");
	const target = wrapTarget({
		dir: options.dir,
		dirGiven: options.dirGiven === true,
		name: options.name,
		host,
		cwd: here,
		cwdEmpty: await isEmptyDirectory(here),
	});
	const empty = await requireEmpty(target, "wrap");
	if (empty !== undefined) return empty;

	const found = await templateAssets("wrap");
	if (found.error !== undefined) return fail("wrap", found.error);

	console.log(`crust wrap, ${url}`);
	line("target", target);

	// The page read is best-effort: every failure is a note, never a refusal. Offline it reads at
	// the bundle's own cap and hands the bytes on, so the document is fetched once, not twice.
	const page = await readPage(url, options.offline ? BUNDLE_PAGE_BYTE_CAP : PAGE_BYTE_CAP);
	if (page.skipped) line("note", page.skipped);
	const name = scaffoldName(options.name, page.metadata.title, host);
	line("name", name);

	// Offline is the one mode that can refuse: an app whose bundle is empty loads nothing, and a
	// scaffold that looks fine and shows a blank surface is the failure this command exists to avoid.
	// The bundle is embedded by `crust build` and served from the app's own origin, so no port is
	// fixed and the surface origin is the literal `"self"`.
	const bundle = options.offline ? await bundlePage(url, target, page) : undefined;
	if (bundle !== undefined && !bundle.ok) return fail("wrap", bundle.message);
	const site = bundle?.ok ? bundle.value : undefined;

	// Derived from the template's own pages, so the grant is exactly what they call.
	const actions = await actionsOf(found.assets!);
	const tokens: Record<string, string> = {
		...nameTokens(name),
		// Offline, the surface origin is the app's own origin, named `"self"`.
		"{{origin}}": site === undefined ? origin : "self",
		// The URL body for the page's JS string: JSON.stringify escaped, quotes stripped.
		// Offline, the surface loads the bundled entry relative to the app's own origin.
		"{{url_text}}": JSON.stringify(
			site === undefined ? page.finalUrl : `/site/${site.entry}`,
		).slice(1, -1),
		"{{icon_line}}": "",
		"{{capabilities}}": renderCapabilities(actions),
		"{{grant_names}}": grantNames(actions),
	};

	// An explicit --icon is the user's own file; otherwise the page's icon is read.
	const notes: string[] = [];
	const icon = await resolveIcon(options.icon, page.metadata.iconUrl);
	if (icon.bytes) {
		const dimensions = pngDimensions(icon.bytes);
		// pngToIcns needs 1024x1024; a smaller source is a scaffold that fails to build.
		if (dimensions && dimensions.width >= 1024 && dimensions.height >= 1024) {
			await Bun.write(join(target, ICON_FILE), icon.bytes);
			tokens["{{icon_line}}"] = `,\n\ticon: "${ICON_FILE}"`;
			line("icon", `${ICON_FILE} (${dimensions.width}x${dimensions.height})`);
		} else {
			const size = dimensions ? `${dimensions.width}x${dimensions.height}` : "not a PNG";
			notes.push(
				`icon skipped, ${size}, and crust build needs at least 1024x1024 for app.icon; ` +
					"pass --icon with a larger PNG",
			);
		}
	} else if (icon.note) {
		notes.push(icon.note);
	}
	for (const note of notes) line("note", note);

	// Every bundle skip is named: a cap that bit and a cross-origin asset are both things a user
	// must know, because the surface will be missing exactly those files.
	if (site !== undefined) {
		line(
			"bundle",
			`${site.files.length} files, ${site.bytes} bytes, root-absolute assets at ` +
				`public/ and relative ones in ${SITE_DIR}/`,
		);
		for (const note of site.notes) line("note", note.text);
	}

	const created = await writeTemplate(target, found.assets!, tokens);
	for (const file of created) line("created", file.relative);

	// No `cd` when the scaffold is the directory the command already ran in: printing one is a no-op
	// that reads like the app landed somewhere else.
	const steps = ["", "next:"];
	if (target !== here) steps.push(`  cd ${target}`);
	steps.push("  bun install", "  bunx crust dev", "  bun run build");
	console.log(`${steps.join("\n")}\n`);
	return 0;
}

/** The icon bytes: an explicit file, else the page's own icon URL, else nothing. */
async function resolveIcon(
	given: string | undefined,
	pageIcon: string | undefined,
): Promise<{ bytes: Uint8Array | undefined; note?: string }> {
	if (typeof given === "string" && given.length > 0) {
		const bytes = await readFile(resolve(given)).catch(() => undefined);
		if (!bytes) return { bytes: undefined, note: `--icon ${given} does not exist` };
		return { bytes: new Uint8Array(bytes) };
	}
	if (pageIcon === undefined)
		return { bytes: undefined, note: "icon skipped, the page names none" };
	return await readIcon(pageIcon);
}
