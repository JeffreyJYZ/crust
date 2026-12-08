/**
 * `testing.scroll`'s page-side script: the argument readers run before this, so every value here is
 * already known to be finite and in range.
 *
 * The answer is `window.scrollX`/`scrollY` read *after* the move, rounded. `behavior: "smooth"` is
 * deliberately absent: it returns before it finishes, so a position read straight after it is the
 * page before the scroll rather than after, and the answer would be a lie. A selector that matches
 * nothing throws `not-found`, the same refusal `click` gives, because the page is the only place
 * that can answer whether an element exists.
 */

import type { TestingScrollBy, TestingScrollTo } from "./testing-scroll-types.ts";
import { wrap } from "./testing-page-prelude.ts";

const json = (value: unknown): string => JSON.stringify(value);

/** One scroll body. Exactly one mode is set, which `requireScroll` proved before this is called. */
export interface ScrollScriptArgs {
	by?: TestingScrollBy;
	to?: TestingScrollTo;
	selector?: string;
}

function bodyOf(args: ScrollScriptArgs): string {
	if (args.by !== undefined) {
		const x = Number(args.by.x ?? 0);
		const y = Number(args.by.y ?? 0);
		return `window.scrollBy(${x}, ${y});
return JSON.stringify({
	ok: true,
	x: Math.round(window.scrollX),
	y: Math.round(window.scrollY)
});`;
	}
	if (args.to === "top") {
		return `window.scrollTo(0, 0);
return JSON.stringify({
	ok: true,
	x: Math.round(window.scrollX),
	y: Math.round(window.scrollY)
});`;
	}
	if (args.to === "bottom") {
		// The full document height, not the viewport's: a page with a sticky footer still has to
		// reach its real end, and the browser clamps anything past it.
		return `var root = document.documentElement;
var height = Math.max(
	root ? root.scrollHeight : 0,
	document.body ? document.body.scrollHeight : 0
);
window.scrollTo(0, height);
return JSON.stringify({
	ok: true,
	x: Math.round(window.scrollX),
	y: Math.round(window.scrollY)
});`;
	}
	const selector = json(args.selector ?? "");
	return `var element = elementFor(${selector});
element.scrollIntoView({ block: "start", inline: "nearest" });
return JSON.stringify({
	ok: true,
	x: Math.round(window.scrollX),
	y: Math.round(window.scrollY)
});`;
}

/** The expression one `testing.scroll` call evaluates in the page. */
export function scrollScript(args: ScrollScriptArgs): string {
	return wrap(bodyOf(args));
}
