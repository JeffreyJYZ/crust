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

import { wrap } from "./testing-page-prelude.ts";
import {
	DEFAULT_WHEEL_STEPS,
	type TestingScrollAt,
	type TestingScrollBy,
	type TestingScrollTo,
} from "./testing-scroll-types.ts";

const json = (value: unknown): string => JSON.stringify(value);

/** One scroll body. Exactly one mode is set, which `requireScroll` proved before this is called. */
export interface ScrollScriptArgs {
	by?: TestingScrollBy;
	to?: TestingScrollTo;
	selector?: string;
	at?: TestingScrollAt;
	deltaX?: number;
	deltaY?: number;
	steps?: number;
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
	if (args.at !== undefined) {
		const x = Number(args.at.x);
		const y = Number(args.at.y);
		const deltaX = Number(args.deltaX ?? 0);
		const deltaY = Number(args.deltaY ?? 0);
		const steps = Number(args.steps ?? DEFAULT_WHEEL_STEPS);
		// WheelEvent only, no `scrollBy` fallback when nothing listens: the caller is driving a
		// handler (a zoomable canvas, a nested panel), and a fallback would scroll the window on
		// top of a handler that handled the wheel without calling `preventDefault`. A synthetic
		// wheel never scrolls by itself in a real page either, so an unlistened wheel honestly
		// answers the unchanged position. `cancelable` is what a handler's `preventDefault`
		// needs; `passive` is a listener-registration option, not an event field, so nothing
		// here can set it and a passive listener simply cannot prevent the default.
		return `var width = window.innerWidth;
var height = window.innerHeight;
if (${x} < 0 || ${y} < 0 || (typeof width === "number" && ${x} >= width) || (typeof height === "number" && ${y} >= height)) fail("bad-request", "wheel point ${x},${y} is outside the viewport");
var element = document.elementFromPoint(${x}, ${y});
if (!element) fail("not-found", "nothing is painted at ${x},${y}");
var WheelCtor = typeof WheelEvent === "function" ? WheelEvent : (typeof MouseEvent === "function" ? MouseEvent : Event);
for (var step = 0; step < ${steps}; step++) {
	var event = new WheelCtor("wheel", {
		bubbles: true,
		cancelable: true,
		composed: true,
		clientX: ${x},
		clientY: ${y},
		deltaX: ${deltaX},
		deltaY: ${deltaY},
		deltaMode: 0
	});
	if (event.deltaX !== ${deltaX}) { try { Object.defineProperty(event, "deltaX", { value: ${deltaX}, configurable: true }); } catch (ignored) {} }
	if (event.deltaY !== ${deltaY}) { try { Object.defineProperty(event, "deltaY", { value: ${deltaY}, configurable: true }); } catch (ignored) {} }
	element.dispatchEvent(event);
}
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
