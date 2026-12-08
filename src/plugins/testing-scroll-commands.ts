/**
 * `testing.scroll`: move the page itself, by a delta, to an end, or to an element.
 *
 * Validation happens here, before any script reaches a page, so a bad argument never costs a bridge
 * round-trip and a refusal names the key that was wrong. The scroll itself is ordinary DOM
 * (`window.scrollBy`, `window.scrollTo`, `element.scrollIntoView`), so nothing moves the cursor,
 * no Accessibility grant is asked for, and the answer is the position read back afterwards.
 *
 * Exactly one of `by`, `to` and `selector` is accepted. Two would make the outcome depend on the
 * order they were applied, and none has nothing to do, so both are caller bugs rather than a
 * default; the refusal names every mode that was given.
 */

import { CrustError } from "../bridge/errors";
import type { NotImplemented } from "./define";
import type { Runner } from "./testing-run";
import type {
	ScrollResult,
	TestingScrollArgs,
	TestingScrollBy,
	TestingScrollTo,
} from "./testing-scroll-types";
import type { TestingFailure } from "./testing-types";

/** The one mode a call names, resolved from the three keys. */
type ScrollMode = { by: TestingScrollBy } | { to: TestingScrollTo } | { selector: string };

const MODES = ["by", "to", "selector"] as const;

/** Every key a scroll call may carry; anything else is refused by name rather than ignored. */
const KEYS = ["label", ...MODES] as const;

/** Refuse an unknown top-level key, then answer which mode keys were given, in read order. */
function named(args: TestingScrollArgs | undefined): string[] {
	if (args !== undefined && (typeof args !== "object" || args === null))
		throw new CrustError(
			"bad-request",
			`crust: testing.scroll: arguments must be an object, got ${JSON.stringify(args)}`,
		);
	const source = (args ?? {}) as Record<string, unknown>;
	for (const key of Object.keys(source)) {
		if (!(KEYS as readonly string[]).includes(key))
			throw new CrustError(
				"bad-request",
				`crust: testing.scroll: no key "${key}", only label, by, to and selector`,
			);
		if (key === "label" && source.label !== undefined) {
			if (typeof source.label !== "string" || source.label.length === 0)
				throw new CrustError(
					"bad-request",
					`crust: testing.scroll: "label" must be a non-empty string when given, got ${JSON.stringify(source.label)}`,
				);
		}
	}
	return MODES.filter((key) => source[key] !== undefined);
}

/** A finite number, or a refusal naming the field that is not one. */
function finite(value: unknown, field: string): number {
	if (typeof value !== "number" || !Number.isFinite(value))
		throw new CrustError(
			"bad-request",
			`crust: testing.scroll: "${field}" must be a finite number, got ${JSON.stringify(value)}`,
		);
	return value;
}

/** `by` needs at least one axis; an empty object scrolls nowhere and is a caller bug. */
function readBy(value: unknown): TestingScrollBy {
	if (typeof value !== "object" || value === null)
		throw new CrustError(
			"bad-request",
			`crust: testing.scroll: "by" must be an object with x and/or y, got ${JSON.stringify(value)}`,
		);
	const raw = value as Record<string, unknown>;
	for (const key of Object.keys(raw)) {
		if (key !== "x" && key !== "y")
			throw new CrustError(
				"bad-request",
				`crust: testing.scroll: "by" has no key "${key}", only x and y`,
			);
	}
	if (raw.x === undefined && raw.y === undefined)
		throw new CrustError("bad-request", 'crust: testing.scroll: "by" needs x and/or y');
	const by: TestingScrollBy = {};
	if (raw.x !== undefined) by.x = finite(raw.x, "by.x");
	if (raw.y !== undefined) by.y = finite(raw.y, "by.y");
	return by;
}

/** The single mode, or the refusal that names what was given. */
export function requireScroll(args: TestingScrollArgs | undefined): ScrollMode {
	const given = named(args);
	if (given.length === 0)
		throw new CrustError(
			"bad-request",
			'crust: testing.scroll: give exactly one of "by", "to", "selector"',
		);
	if (given.length > 1)
		throw new CrustError(
			"bad-request",
			`crust: testing.scroll: give exactly one of "by", "to", "selector", got ${given.map((key) => `"${key}"`).join(", ")}`,
		);
	const source = args ?? {};
	if (source.by !== undefined) return { by: readBy(source.by) };
	if (source.to !== undefined) {
		const to = source.to;
		if (to !== "top" && to !== "bottom")
			throw new CrustError(
				"bad-request",
				`crust: testing.scroll: "to" must be "top" or "bottom", got ${JSON.stringify(to)}`,
			);
		return { to };
	}
	const selector = source.selector;
	if (typeof selector !== "string" || selector.length === 0)
		throw new CrustError(
			"bad-request",
			`crust: testing.scroll: "selector" must be a non-empty string, got ${JSON.stringify(selector)}`,
		);
	return { selector };
}

export function scrollCommands(run: Runner) {
	return {
		/** Move the page, then answer the position it actually reached. */
		scroll: async (
			args: TestingScrollArgs,
		): Promise<ScrollResult | TestingFailure | NotImplemented> =>
			run<ScrollResult>("scroll", {
				...requireScroll(args),
				label: args?.label,
			}),
	};
}
