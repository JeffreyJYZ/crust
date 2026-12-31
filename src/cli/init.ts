import { readdir, stat } from "node:fs/promises";
import { basename, resolve } from "node:path";

import {
	nameTokens,
	templateAssets,
	TEMPLATES,
	writeTemplate,
	type TemplateName,
} from "./scaffold.ts";
import { writeWorkflow } from "./workflow.ts";
import { fail, line, type CliOptions } from "./util.ts";

export { applyTokens, crustDep, packageName, TEMPLATES, type TemplateName } from "./scaffold.ts";

type Framework = Exclude<TemplateName, "vanilla" | "wrap">;

/** The flags init accepts, in the order errors name them. */
const FRAMEWORKS = [
	"react",
	"next",
	"svelte",
	"vue",
	"solid",
] as const satisfies readonly Framework[];

/** `--react`, `--next`, `--svelte`, `--vue`, `--solid` and the scaffolds they copy. */
const DESCRIPTION: Record<Framework, string> = {
	react: "React + Vite",
	next: "Next.js with a static export",
	svelte: "Svelte + Vite",
	vue: "Vue + Vite",
	solid: "Solid + Vite",
};

/** `crust init` options: the shared CLI options plus the template flags. */
export interface InitOptions extends CliOptions {
	/** `--react`: copy the React + Vite template. */
	react?: boolean;
	/** `--next`: copy the Next.js static-export template. */
	next?: boolean;
	/** `--svelte`: copy the Svelte + Vite template. */
	svelte?: boolean;
	/** `--vue`: copy the Vue + Vite template. */
	vue?: boolean;
	/** `--solid`: copy the Solid + Vite template. */
	solid?: boolean;
	/** `--github`: also write the GitHub release workflow. */
	github?: boolean;
}

const VITE_HINT = "bun run build          (vite build → dist/web, then crust build → dist/)";

/** The one line that follows a template, printed under `next:`. */
const BUILD_HINT: Partial<Record<TemplateName, string>> = {
	react: VITE_HINT,
	next: "bun run build          (next build → out/, then crust build → dist/)",
	svelte: VITE_HINT,
	vue: VITE_HINT,
	solid: VITE_HINT,
};

/**
 * `crust init [dir] [--react | --next | --svelte | --vue | --solid]`, copy a template into an empty directory. The templates ship as real files rather than string literals, so a user can read what they will get and this command has nothing to keep in sync. A checkout running `init` pins the dependency as `link:` so `bun install && bunx crust dev` works against the live tree; a release pins the matching `v<version>` tag so two people scaffolding a week apart get the same code.
 * No flag is `templates/default/` (plain HTML, no bundler); `--react`, `--svelte`, `--vue` and `--solid` are Vite apps into `dist/web/`, `--next` is Next's app router with `output: "export"` into `out/`. Two flags at once are refused naming each, and a non-empty directory is refused rather than merged, silently overwriting someone's `public/index.html` is worse than stopping.
 */
export async function init(options: InitOptions): Promise<number> {
	const chosen = FRAMEWORKS.filter((flag) => options[flag] === true);
	if (chosen.length > 1) {
		return fail(
			"init",
			`${chosen.map((flag) => `--${flag}`).join(", ")} choose different scaffolds, pass one: ` +
				chosen.map((flag) => `--${flag} is ${DESCRIPTION[flag]}`).join(", "),
		);
	}

	const target = resolve(options.dir);
	const templateName: TemplateName = chosen[0] ?? "vanilla";

	const empty = await requireEmpty(target, "init");
	if (empty !== undefined) return empty;

	const found = await templateAssets(templateName);
	if (found.error !== undefined) return fail("init", found.error);

	const name = basename(target).length > 0 ? basename(target) : "crust app";
	console.log(`crust init, ${target}`);
	line("template", `${TEMPLATES[templateName]}/`);
	const created = await writeTemplate(target, found.assets!, nameTokens(name));

	for (const file of created) line("created", file.relative);
	if (options.github === true) {
		const result = await writeWorkflow(target);
		if (result.error !== undefined) return fail("init", result.error);
		line("created", result.relative);
	}
	const steps = ["", "next:", `  cd ${target}`, "  bun install", "  bunx crust dev"];
	const hint = BUILD_HINT[templateName];
	if (hint) steps.push(`  ${hint}`);
	console.log(`${steps.join("\n")}\n`);
	return 0;
}

/**
 * The directory a scaffold writes into, refused when it already holds anything. Shared with
 * `crust wrap` so both refuse a non-empty target in the same words: silently merging into someone
 * else's `public/index.html` is worse than stopping. Returns the refusal's exit code, or undefined
 * when the target is empty or new.
 */
export async function requireEmpty(target: string, command: string): Promise<number | undefined> {
	const info = await stat(target).catch(() => undefined);
	if (info && !info.isDirectory()) {
		return fail(command, `${target} exists and is not a directory`);
	}
	if (info) {
		const entries = await entriesOf(target);
		if (entries.length > 0) {
			const shown = entries.slice(0, 5).join(", ");
			const extra = entries.length > 5 ? `, +${entries.length - 5} more` : "";
			return fail(
				command,
				`${target} is not empty (${entries.length} entr${entries.length === 1 ? "y" : "ies"}: ` +
					`${shown}${extra}), ${command} writes into an empty directory or a new one, ` +
					"so nothing of yours is overwritten",
			);
		}
	}
	return undefined;
}

/**
 * The entries a scaffold would collide with, `.DS_Store` ignored. One definition, because a second
 * idea of "empty" would make `requireEmpty` and `isEmptyDirectory` disagree about the same folder.
 */
async function entriesOf(target: string): Promise<string[]> {
	return (await readdir(target)).filter((name) => name !== ".DS_Store");
}

/**
 * Whether a directory holds nothing a scaffold would collide with, `.DS_Store` ignored. A path
 * that does not exist counts as empty and a file does not, which is what lets `crust wrap` decide
 * between scaffolding in place and using a `<host>` subdirectory before it refuses anything.
 */
export async function isEmptyDirectory(target: string): Promise<boolean> {
	const info = await stat(target).catch(() => undefined);
	if (info === undefined) return true;
	if (!info.isDirectory()) return false;
	return (await entriesOf(target)).length === 0;
}
