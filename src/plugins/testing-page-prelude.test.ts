/**
 * `visible()` against real CSS behaviour: opacity is multiplicative down the whole ancestor chain,
 * while visibility is inherited but a child may turn it back on. A parent with opacity 0 hides the
 * subtree even though the child's own box and style are ordinary.
 */

import { describe, expect, test } from "bun:test";

import { PRELUDE } from "./testing-page-prelude.ts";
import { pageScript } from "./testing-script.ts";
import { answered } from "./testing-args.ts";

interface Stub {
	style: Record<string, string>;
	parentElement?: Stub;
	attributes: unknown[];
	textContent: string;
	value?: string;
	getBoundingClientRect(): { left: number; top: number; width: number; height: number };
}

function element(style: Record<string, string> = {}, parentElement?: Stub): Stub {
	return {
		style,
		parentElement,
		attributes: [],
		textContent: "",
		getBoundingClientRect: () => ({ left: 0, top: 0, width: 20, height: 10 }),
	};
}

const styleOf = (node: Stub): Record<string, string> => ({
	display: node.style.display ?? "block",
	visibility: node.style.visibility ?? "visible",
	opacity: node.style.opacity ?? "1",
});

// PRELUDE defines `visible` as a local `var`; return it with getComputedStyle injected.
const visible = new Function("getComputedStyle", `${PRELUDE}\nreturn visible;`)(styleOf) as (
	node: Stub,
) => boolean;

describe("testing visible() ancestor rules", () => {
	test("a child under opacity:0 is invisible even with its own ordinary style and box", () => {
		const parent = element({ opacity: "0" });
		const child = element({}, parent);
		expect(visible(child)).toBe(false);
	});

	test("a grandparent at opacity:0 hides the whole subtree", () => {
		const grandparent = element({ opacity: "0" });
		const parent = element({}, grandparent);
		const child = element({}, parent);
		expect(visible(child)).toBe(false);
	});

	test("a half-opacity ancestor does not hide the child", () => {
		const parent = element({ opacity: "0.5" });
		expect(visible(element({}, parent))).toBe(true);
	});

	test("visibility:hidden on a parent re-enabled on the child stays visible", () => {
		const parent = element({ visibility: "hidden" });
		const child = element({ visibility: "visible" }, parent);
		expect(visible(child)).toBe(true);
	});

	test("the element's own opacity:0 or display:none still hides it", () => {
		expect(visible(element({ opacity: "0" }))).toBe(false);
		expect(visible(element({ display: "none" }))).toBe(false);
	});

	test("a display:none ancestor hides the subtree", () => {
		expect(visible(element({}, element({ display: "none" })))).toBe(false);
	});

	test("an ordinary chain is visible", () => {
		expect(visible(element({}, element({})))).toBe(true);
	});
});

describe("testing query uses the same visible rule", () => {
	test("a transparent ancestor is reported invisible through the real query script", () => {
		const parent = element({ opacity: "0" });
		const child = element({}, parent);
		const evaluate = new Function(
			"document",
			"getComputedStyle",
			`return ${pageScript("query", { selector: "#child" })};`,
		);
		const raw = evaluate({ querySelector: () => child }, styleOf) as string;
		const answer = answered("query", raw);
		expect(answer).toMatchObject({ ok: true, exists: true, visible: false });
	});
});
