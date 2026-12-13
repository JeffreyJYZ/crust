/**
 * `testing.scroll`'s wheel arguments: the point a wheel lands on and the deltas it carries, read
 * before any script reaches a page. Split from `testing-scroll-commands.ts` so neither file passes
 * the line cap; every refusal names the key that was wrong.
 */

import { CrustError } from "../bridge/errors";
import type { TestingScrollArgs, TestingScrollAt } from "./testing-scroll-types";

/** A finite number, or a refusal naming the field that is not one. */
export function finite(value: unknown, field: string): number {
	if (typeof value !== "number" || !Number.isFinite(value))
		throw new CrustError(
			"bad-request",
			`crust: testing.scroll: "${field}" must be a finite number, got ${JSON.stringify(value)}`,
		);
	return value;
}

/** `at` needs both axes; a missing one would fire the wheel at an edge the caller never named. */
export function readAt(value: unknown): TestingScrollAt {
	if (typeof value !== "object" || value === null)
		throw new CrustError(
			"bad-request",
			`crust: testing.scroll: "at" must be an object with x and y, got ${JSON.stringify(value)}`,
		);
	const raw = value as Record<string, unknown>;
	for (const key of Object.keys(raw)) {
		if (key !== "x" && key !== "y")
			throw new CrustError(
				"bad-request",
				`crust: testing.scroll: "at" has no key "${key}", only x and y`,
			);
	}
	if (raw.x === undefined || raw.y === undefined)
		throw new CrustError(
			"bad-request",
			`crust: testing.scroll: "at" needs both x and y, got ${JSON.stringify(value)}`,
		);
	return { x: finite(raw.x, "at.x"), y: finite(raw.y, "at.y") };
}

/** The wheel's own keys: at least one delta, each finite, and `steps` a positive integer. */
export function readWheel(source: TestingScrollArgs) {
	if (source.deltaX === undefined && source.deltaY === undefined)
		throw new CrustError(
			"bad-request",
			'crust: testing.scroll: give at least one of "deltaX", "deltaY" with "at"',
		);
	const wheel: { deltaX?: number; deltaY?: number; steps?: number } = {};
	if (source.deltaX !== undefined) wheel.deltaX = finite(source.deltaX, "deltaX");
	if (source.deltaY !== undefined) wheel.deltaY = finite(source.deltaY, "deltaY");
	if (source.steps !== undefined) {
		if (typeof source.steps !== "number" || !Number.isInteger(source.steps) || source.steps < 1)
			throw new CrustError(
				"bad-request",
				`crust: testing.scroll: "steps" must be a positive integer, got ${JSON.stringify(source.steps)}`,
			);
		wheel.steps = source.steps;
	}
	return wheel;
}
