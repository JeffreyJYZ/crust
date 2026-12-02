import { isAbsolute } from "node:path";

import { validateEnvPassthrough } from "./validate-env-passthrough.ts";
import type { Validator } from "./validator.ts";

export const SHELL_KEYS = ["allow", "cwdRoot", "envPassthrough"] as const;

/**
 * Programs that carry their own execution primitive. A language (`sh -c`, `node -e`, `python -c`)
 * is the obvious case, but so is `awk 'BEGIN{system("…")}'`, `find . -exec …`, `tar
 * --checkpoint-action=exec=…`, `npx -c …` or `git -c core.fsmonitor=…`: the page supplies argv and
 * the permitted binary runs it. Naming any of these hands the page every binary and every file
 * this process can reach, so the allow list stops bounding what runs.
 */
const EXECUTION_CAPABLE = new Set([
	"awk",
	"gawk",
	"mawk",
	"sed",
	"find",
	"xargs",
	"tar",
	"git",
	"busybox",
	"npx",
	"npm",
	"pnpm",
	"yarn",
	"make",
	"cmake",
	"sudo",
	"ssh",
	"go",
	"java",
	"javac",
	"powershell",
	"pwsh",
	"cmd",
	"osascript",
	"sh",
	"bash",
	"zsh",
	"dash",
	"ksh",
	"fish",
	"csh",
	"tcsh",
	"env",
	"node",
	"nodejs",
	"bun",
	"deno",
	"python",
	"perl",
	"ruby",
	"php",
	"lua",
	"rscript",
]);

/** Strip a Windows suffix and a common version suffix: `python3.12`, `node20`, `powershell.exe`. */
function primitiveOf(base: string): string {
	return base
		.toLowerCase()
		.replace(/\.(?:exe|bat|cmd|ps1)$/, "")
		.replace(/[0-9.]+$/, "");
}

/** The program name an entry names, whether it is a bare name or an absolute path. */
function baseName(entry: string): string {
	return entry.split(/[\\/]/).pop() ?? entry;
}

/**
 * A program entry is a bare name or an absolute path. A relative path would be
 * resolved against a `cwd` the page supplies, so the same entry would name
 * different programs; the runtime refuses those, and so does this.
 *
 * An interpreter is accepted but warned about, never refused: an app that ships
 * one deliberately is its own decision, and a refusal would only be worked around
 * by allowlisting the same binary under another name.
 */
export function validateShell(v: Validator, value: unknown): void {
	if (value === undefined) return;
	const shell = v.object("shell", value);
	if (!shell) return;
	v.only(shell, "shell", SHELL_KEYS);
	validateEnvPassthrough(v, shell, "shell");
	const cwdRoot = v.string(shell, "cwdRoot", "shell", false);
	// The consumer resolves cwdRoot against process.cwd(), which is the project under `crust dev` but `/` in a
	// built app — so a relative root draws a different boundary in each. Refuse it here, as fs.scope does.
	if (cwdRoot !== undefined && !isAbsolute(cwdRoot)) {
		v.fail("shell.cwdRoot", "an absolute path", cwdRoot);
	}

	const allow = shell.allow;
	if (allow === undefined) return;
	if (!Array.isArray(allow)) {
		v.fail("shell.allow", "an array of program names", allow);
		return;
	}
	allow.forEach((item, index) => {
		const path = `shell.allow[${index}]`;
		if (typeof item !== "string" || item.trim() === "") {
			v.fail(path, "a non-empty string", item);
			return;
		}
		if ((item.includes("/") || item.includes("\\")) && !isAbsolute(item)) {
			v.fail(path, "a bare program name or an absolute path", item);
			return;
		}
		const base = baseName(item);
		if (!EXECUTION_CAPABLE.has(primitiveOf(base))) return;
		console.warn(
			`crust config: ${path} ${JSON.stringify(item)} is an interpreter or an execution-capable tool — ` +
				`allowing ${base} lets a page run any program and read any file this app can reach, ` +
				"so the allow list no longer bounds what runs",
		);
	});
}
