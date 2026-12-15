/**
 * `shim_sheet_cancel` sends `-cancel:` by hand. The colon names one explicit
 * argument (sender), so the `objc_msgSend` cast and the call must both carry
 * `self`, `_cmd` and that sender. A two-argument send lets the method read an
 * unspecified register as its sender; no fake-panel test reaches this call.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const source = readFileSync(join(import.meta.dir, "sheet_result.c"), "utf8");

function cancelSend(): { cast: string; call: string; selector: string } {
	const at = source.indexOf("int shim_sheet_cancel");
	if (at < 0) throw new Error("crust: shim_sheet_cancel is missing from sheet_result.c");
	const body = source.slice(at);
	const send = body.match(/\(void \(\*\)\(([^)]*)\)\)objc_msgSend\)\(([^;]*)\);/);
	const sel = body.match(/sel_registerName\("([^"]+)"\)/);
	if (!send || !sel) throw new Error("crust: could not read the cancel: send");
	return { cast: send[1] ?? "", call: send[2] ?? "", selector: sel[1] ?? "" };
}

function argCount(list: string): number {
	if (list.trim() === "") return 0;
	let depth = 0;
	let count = 1;
	for (const char of list) {
		if (char === "(") depth++;
		else if (char === ")") depth--;
		else if (char === "," && depth === 0) count++;
	}
	return count;
}

describe("shim_sheet_cancel objc_msgSend arity", () => {
	test("the selector is cancel: with one explicit sender argument", () => {
		expect(cancelSend().selector).toBe("cancel:");
	});

	test("the cast and the call carry self, _cmd and the sender", () => {
		const { cast, call, selector } = cancelSend();
		const expected = 2 + (selector.match(/:/g) ?? []).length;
		expect(argCount(cast)).toBe(expected);
		expect(argCount(call)).toBe(expected);
	});
});
