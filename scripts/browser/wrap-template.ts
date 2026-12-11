/**
 * The wrap template's files, read from disk at run time and validated against what the proof
 * drives. Nothing is copied, so a renamed file, a changed script list or a lost stylesheet is a
 * thrown error rather than a run against stale source.
 */

import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

/** The page the scaffold would open: one origin, so a foreign one is a real refusal. */
export const WRAPPED_URL = "https://wrap.test/start";
export const WRAPPED_ORIGIN = "https://wrap.test";
/** The scripts `index.html` must load, in order; anything else is a template change to fail on. */
export const SCRIPTS = ["/notice.js", "/app.js"] as const;

/** The name the stub reports for `app.info`, so the bar's config-driven label is asserted. */
export const APP_NAME = "Wrap Demo";
const TEMPLATE = resolve(import.meta.dir, "../../templates/wrap/public");

export interface Template {
	/** The `<body>` markup, tokens applied: the bar, the notice row, the surface, the scripts. */
	body: string;
	/** Every file to serve, keyed by its path in the page (`/app.js`), contents substituted. */
	files: Map<string, string>;
	/** The stylesheets the template names, in order, so the served head points at the real ones. */
	styles: string[];
}

/** Apply the tokens `crust wrap` substitutes, in one pass, from the page's own constants. */
function tokens(text: string): string {
	return text
		.replaceAll("{{name_html}}", APP_NAME)
		.replaceAll("{{url_text}}", JSON.stringify(WRAPPED_URL).slice(1, -1));
}

/**
 * The same template aimed at another start URL, for the capture run: its surface loads a locally
 * served page instead of the proof's fictional origin, and every other token stays as scaffolded.
 */
export function withUrl(template: Template, url: string): Template {
	const body = JSON.stringify(url).slice(1, -1);
	const from = JSON.stringify(WRAPPED_URL).slice(1, -1);
	const swap = (text: string) => text.replaceAll(from, body);
	const files = new Map<string, string>();
	for (const [path, content] of template.files) files.set(path, swap(content));
	return { body: swap(template.body), files, styles: template.styles };
}

/** One template file, with a failure that says which file moved rather than testing a copy. */
async function source(file: string): Promise<string> {
	try {
		return await readFile(join(TEMPLATE, file), "utf8");
	} catch {
		throw new Error(`wrap page: templates/wrap/public/${file} is missing, the page moved`);
	}
}

/** Read and validate the template. A changed script list or a lost stylesheet fails loudly. */
export async function readTemplate(): Promise<Template> {
	const index = await source("index.html");
	const markup = /<body[^>]*>([\s\S]*)<\/body>/i.exec(index)?.[1];
	if (markup === undefined) throw new Error("wrap page: index.html has no <body>");
	const bare = markup.replace(/<!--[\s\S]*?-->/g, "");
	const scripts = [...bare.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/gi)].map(
		(match) => match[1] ?? "",
	);
	if (scripts.join(",") !== SCRIPTS.join(",")) {
		throw new Error(
			`wrap page: index.html loads ${scripts.join(", ") || "no scripts"}; ` +
				`expected ${SCRIPTS.join(", ")} in that order`,
		);
	}
	const style = [...index.matchAll(/<link\b[^>]*\bhref="([^"]+\.css)"/gi)].map(
		(match) => match[1] ?? "",
	);
	if (style.length === 0) throw new Error("wrap page: index.html names no stylesheet");
	const files = new Map<string, string>();
	for (const path of style) files.set(path, tokens(await source(path.slice(1))));
	for (const path of scripts) files.set(path, tokens(await source(path.slice(1))));
	return { body: tokens(markup), files, styles: style };
}
