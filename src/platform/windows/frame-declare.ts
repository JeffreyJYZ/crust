/**
 * Declaration scanning for the frame rule. Kept apart from `frames.ts` so each file stays under the
 * line cap; the element sizes, the statement list and the per-declarator parse are one decision.
 */

/** Bytes per element, for every element type this unit declares. `*` is handled separately. */
const SIZES: Record<string, number> = {
	char: 1,
	"unsigned char": 1,
	int: 4,
	shim_wchar: 2,
	shim_u64: 8,
};

const POINTER = 8;

/** Statement keywords that occupy the same slot as a type in `return buf[0]` and `sizeof x[1]`. */
export const STATEMENTS = new Set([
	"return",
	"if",
	"else",
	"while",
	"for",
	"do",
	"switch",
	"case",
	"default",
	"break",
	"continue",
	"goto",
	"sizeof",
	"typedef",
	"struct",
	"union",
	"enum",
]);

export interface LocalArray {
	file: string;
	line: number;
	text: string;
	/** The enclosing function's name, empty when the declaration is not inside one. */
	scope: string;
	/** `undefined` when the element type or the bound could not be measured, which is also a failure. */
	bytes: number | undefined;
}

/** Comments and literals as spaces, so a comment documenting `shim_wchar x[4096]` is not a declaration. */
export function blank(text: string): string {
	let out = "";
	let index = 0;
	while (index < text.length) {
		const char = text[index];
		const next = text[index + 1];
		if (char === "/" && next === "*") {
			const end = text.indexOf("*/", index + 2);
			const stop = end < 0 ? text.length : end + 2;
			out += text.slice(index, stop).replace(/[^\n]/g, " ");
			index = stop;
		} else if (char === "/" && next === "/") {
			const end = text.indexOf("\n", index);
			const stop = end < 0 ? text.length : end;
			out += " ".repeat(stop - index);
			index = stop;
		} else if (char === '"' || char === "'") {
			let scan = index + 1;
			while (scan < text.length && text[scan] !== char) scan += text[scan] === "\\" ? 2 : 1;
			const stop = Math.min(scan + 1, text.length);
			out += " ".repeat(stop - index);
			index = stop;
		} else {
			out += char;
			index++;
		}
	}
	return out;
}

/** Drop an initialiser, then split at top-level commas, so `a[2], b[2]` and `= {0}` both parse. */
export function declarators(text: string): string[] {
	let depth = 0;
	let cut = text.length;
	const commas: number[] = [];
	for (let index = 0; index < text.length; index++) {
		const char = text[index];
		if (char === "[" || char === "(" || char === "{") depth++;
		else if (char === "]" || char === ")" || char === "}") depth--;
		else if (char === "=" && depth === 0 && text[index + 1] !== "=") {
			cut = index;
			break;
		} else if (char === "," && depth === 0) commas.push(index);
	}
	const clean = text.slice(0, cut);
	const parts: string[] = [];
	let start = 0;
	for (const comma of commas) {
		parts.push(clean.slice(start, comma));
		start = comma + 1;
	}
	parts.push(clean.slice(start));
	return parts;
}

/**
 * One declaration, when it is a local array. `static` storage lives in the image and costs no frame.
 * Every declarator keeps its own bound and its own pointer stars: `char small[1], *large[512]` is a
 * one-byte array followed by a 4096-byte one.
 */
export function declaration(file: string, line: number, raw: string, scope: string): LocalArray[] {
	const text = raw.trim();
	if (!text || /^static\b/.test(text)) return [];
	const parts = declarators(text);
	const first = /^([A-Za-z_][\w\s]*?\*?)\s+(\*+\s*)?([A-Za-z_]\w*)\s*((?:\[[^\]]*\])+)$/.exec(
		(parts[0] ?? "").trim(),
	);
	if (!first) return [];
	const type = (first[1] ?? "")
		.replace(/\b(?:volatile|const|register|signed)\b\s*/g, "")
		.replace(/\*/g, "")
		.trim();
	if (STATEMENTS.has(type)) return [];
	const size = SIZES[type];
	return parts.flatMap((part, index) => {
		const decl = part.trim();
		const shape =
			index === 0 ? first : /^(\*+\s*)?([A-Za-z_]\w*)\s*((?:\[[^\]]*\])+)$/.exec(decl);
		if (!shape) return [];
		const pointer =
			index === 0 ? Boolean(first[2]) || (first[1] ?? "").includes("*") : Boolean(shape[1]);
		const boundsSource = index === 0 ? first[4] : shape[3];
		const bounds = [...(boundsSource ?? "").matchAll(/\[\s*([^\]]*?)\s*\]/g)].map((m) =>
			(m[1] ?? "").trim(),
		);
		const elements = bounds.every((bound) => /^\d+$/.test(bound))
			? bounds.reduce((total, bound) => total * Number(bound), 1)
			: undefined;
		const bytes =
			elements === undefined || size === undefined
				? undefined
				: elements * (pointer ? POINTER : size);
		return [{ file, line, scope, text: index === 0 ? decl : `${type} ${decl}`, bytes }];
	});
}
