/**
 * **The frame rule, as code.** A local array of 4096 bytes or more makes TinyCC's PE code generator
 * emit `mov v, eax; call __chkstk` instead of the inline `sub rsp, imm32` prologue (`v` is the locals
 * plus the 32-byte `func_scratch`, and the branch is `v >= 4096`). Nothing in this unit's link set
 * defines `__chkstk`, so the call jumps into a relocation filled with `-1`, the
 * `0xFFFFFFFFFFFFFFFF` the Windows runs reported, measured on `windows-latest` with a 4096-byte probe
 * that died and a 2048-byte one that answered 1.
 *
 * So the unit may never grow a frame that big. `frame.test.ts` is what enforces it rather than a
 * comment someone has to remember; this module is the scan it runs, kept apart so the test file stays
 * under the line cap and so a probe script can print the same list.
 */
import { type LocalArray, blank, declaration, STATEMENTS } from "./frame-declare.ts";
import { readShimPart, SHIM_PART_NAMES } from "./shim-source.ts";

export type { LocalArray } from "./frame-declare.ts";

/** The frame size at which the prologue changes shape. */
export const FRAME_LIMIT = 4096;

/**
 * Every local array in one shim part. Braces are tracked so a struct body and a file-scope declaration
 * are both skipped; `segment` accumulates a declaration across lines and resets at `;`, `{` and `}`.
 * `scopes` parallels the brace stack so each array names the function whose frame it costs: two
 * 2,048-byte locals in one function cross the limit that each alone stays under.
 */
export function localArrays(file: string, source: string): LocalArray[] {
	const text = blank(source);
	const found: LocalArray[] = [];
	const structish: boolean[] = [];
	const scopes: string[] = [];
	let segment = "";
	let segmentLine = 1;
	let line = 1;
	let initializer = 0;
	for (const char of text) {
		if (char === "\n") {
			line++;
			segment += char;
		} else if (char === "{") {
			// `buf[4096] = {0}` is a declaration, not a nested block to skip.
			if (initializer > 0 || /\]\s*=/.test(segment)) {
				initializer++;
				segment += char;
			} else {
				const isStruct = /\b(struct|union|enum)\b/.test(segment);
				const named = /([A-Za-z_]\w*)\s*\([^)]*\)\s*$/.exec(segment)?.[1] ?? "";
				const parent = scopes[scopes.length - 1] ?? "";
				structish.push(isStruct);
				scopes.push(isStruct ? "" : STATEMENTS.has(named) || !named ? parent : named);
				segment = "";
				segmentLine = line;
			}
		} else if (char === "}") {
			if (initializer > 0) {
				initializer--;
				segment += char;
			} else {
				structish.pop();
				scopes.pop();
				segment = "";
				segmentLine = line;
			}
		} else if (char === ";") {
			if (structish.length > 0 && !structish.includes(true)) {
				found.push(
					...declaration(file, segmentLine, segment, scopes[scopes.length - 1] ?? ""),
				);
			}
			segment = "";
			segmentLine = line;
		} else {
			segment += char;
		}
	}
	return found;
}

/** Every local array in the unit, one entry per declaration. */
export function unitArrays(): LocalArray[] {
	return SHIM_PART_NAMES.flatMap((name) => localArrays(name, readShimPart(name)));
}

/**
 * The entries the rule forbids: an unmeasurable array, or a function whose arrays add up to the
 * limit or more. Every array of that function is printed, so a reader sees all the locals that have
 * to shrink rather than only the last one the scanner happened to visit.
 */
export function offences(entries: LocalArray[]): string[] {
	const totals = new Map<string, number>();
	for (const entry of entries) {
		const key = `${entry.file}\0${entry.scope}`;
		totals.set(key, (totals.get(key) ?? 0) + (entry.bytes ?? 0));
	}
	return entries
		.filter(
			(entry) =>
				entry.bytes === undefined ||
				(totals.get(`${entry.file}\0${entry.scope}`) ?? 0) >= FRAME_LIMIT,
		)
		.map((entry) => `${entry.file}:${entry.line} ${entry.text} = ${entry.bytes} bytes`);
}
