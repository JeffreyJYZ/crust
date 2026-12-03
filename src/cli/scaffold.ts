/**
 * The scaffold machinery `crust init` and `crust wrap` both copy through: the template list, the token
 * substitution and the dependency pin. It lives here rather than in `init.ts` because a second command
 * that writes an app must not grow a second copy of the same loop — two copies drift, and the drift
 * shows up as a scaffold that needs a hand edit before it builds.
 */

import { existsSync } from "node:fs";
import { join } from "node:path";

import { listAssets, type CrustAsset } from "./assets.ts";
import { crustRoot, VERSION } from "./util.ts";

/** The scaffold sources. Copied, never assembled from strings in a command file. */
export const TEMPLATES = {
	vanilla: "templates/default",
	react: "templates/react",
	next: "templates/next",
	svelte: "templates/svelte",
	vue: "templates/vue",
	solid: "templates/solid",
	wrap: "templates/wrap",
} as const;

export type TemplateName = keyof typeof TEMPLATES;

/** A directory name become a package name: lowercase, dots and dashes kept. */
export function packageName(raw: string): string {
	const slug = raw
		.toLowerCase()
		.replace(/[^a-z0-9._-]+/g, "-")
		.replace(/^[.-]+|[.-]+$/g, "");
	return slug.length > 0 ? slug : "crust-app";
}

/** A semver release version, the only shape with a matching `v` tag to pin. */
const RELEASE_VERSION = /^\d+\.\d+\.\d+$/;

/**
 * The dependency specifier a scaffold pins the crust package to. A checkout links the live directory;
 * a release name pins the matching `v<version>` tag, so `bun install` cannot drift to whatever `main`
 * is on install day. Bun resolves forward slashes on Windows, so a native `C:\a\crust` root is
 * normalised to `C:/a/crust` before substitution: raw `\a` and `\c` are not valid JSON escapes and
 * would make the scaffold's package.json unparseable. A checkout's `link:` still resolves to one
 * realpath, the invariant `framework.ts:22` relies on to keep CLI and project on one module instance.
 */
export function crustDep(root: string, isCheckout: boolean, version: string): string {
	if (isCheckout) return `link:${root.replaceAll("\\", "/")}`;
	// A local/development build (`0.1.30-dev`) has no release tag. Pinning
	// `v0.1.30-dev` would name a tag that does not exist and break `bun install`,
	// so fall back to the unpinned specifier that resolves to the latest commit.
	return RELEASE_VERSION.test(version)
		? `github:JeffreyJYZ/crust#v${version}`
		: "github:JeffreyJYZ/crust";
}

/** The tokens every scaffold substitutes, from a display name. */
export function nameTokens(name: string): Record<string, string> {
	return {
		// The TS/JS string body for a directory name: JSON.stringify escaped,
		// with its outer quotes stripped so the template stays valid TypeScript.
		"{{name_text}}": JSON.stringify(name).slice(1, -1),
		// The HTML form is the same name escaped for the document.
		"{{name_html}}": name
			.replaceAll("&", "&amp;")
			.replaceAll("<", "&lt;")
			.replaceAll(">", "&gt;")
			.replaceAll('"', "&quot;"),
		"{{package}}": packageName(name),
		// A checkout pins the live directory; anything else (a `bunx` run, a
		// registry install) has to name the package, because the directory it is
		// running from is a cache path that will not survive.
		"{{crust_dep}}": crustDep(crustRoot, existsSync(join(crustRoot, ".git")), VERSION),
	};
}

/**
 * Replace the template tokens in a UTF-8 file. Binary files never reach this.
 *
 * One pass, and a function replacer: a string replacement interprets `$&`, `$'`, `` $` `` and `$1`
 * inside a directory name, so `my$&app` put the token back in the scaffold and `a$'b` spliced the
 * rest of the template file into it. One pass also stops a substituted name that happens to look
 * like another token from being rewritten again.
 */
export function applyTokens(bytes: Uint8Array, tokens: Record<string, string>): string {
	const text = Buffer.from(bytes).toString("utf8");
	const escape = (part: string) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const pattern = new RegExp(Object.keys(tokens).map(escape).join("|"), "g");
	return text.replace(pattern, (token) => tokens[token] ?? token);
}

/** One file a scaffold wrote, as the caller prints it. */
export interface WrittenFile {
	/** Path relative to the target directory, with forward slashes. */
	relative: string;
}

/**
 * Copy every asset of one template into `target`, substituting tokens. Returns the files in the
 * order they were written, which is the order the caller prints.
 *
 * npm renames a nested `.gitignore` to `.npmignore` when packing, so a template keeps it under a
 * plain name and it is renamed on copy.
 */
export async function writeTemplate(
	target: string,
	template: readonly CrustAsset[],
	tokens: Record<string, string>,
): Promise<WrittenFile[]> {
	const written: WrittenFile[] = [];
	for (const asset of template) {
		const relative = asset.relative === "gitignore" ? ".gitignore" : asset.relative;
		const bytes = await asset.bytes();
		const out = join(target, relative);
		await Bun.write(out, bytes.includes(0) ? bytes : Buffer.from(applyTokens(bytes, tokens)));
		written.push({ relative });
	}
	return written;
}

/** A template's assets, or a message naming what was missing. */
export async function templateAssets(
	name: TemplateName,
): Promise<{ assets: CrustAsset[]; error: undefined } | { assets: undefined; error: string }> {
	const assets = await listAssets(TEMPLATES[name]).catch(() => undefined);
	if (!assets || assets.length === 0) {
		return {
			assets: undefined,
			error:
				`the crust installation has no ${TEMPLATES[name]} — expected ` +
				`${join(crustRoot, TEMPLATES[name])} on disk, or the same path embedded ` +
				"with --asset. The package was installed without its templates/ directory",
		};
	}
	return { assets, error: undefined };
}
