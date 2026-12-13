/**
 * The drive half of `crust:testing`: `click`, `clickAt`, `type`, `key` and `hover`. Each one
 * dispatches ordinary DOM events in the window's own page, so nothing here posts an event outside
 * the webview and the human's cursor never moves.
 */

import { CrustError } from "../bridge/errors";
import { requireSelector, requireText } from "./testing-args";
import { pointerModifiersArg } from "./testing-pointer";
import type { Runner } from "./testing-run";
import type {
	ClickedResult,
	DragResult,
	HoveredResult,
	KeyResult,
	PointerResult,
	TestingDragArgs,
	TestingKeyArgs,
	TestingModifiers,
	TestingPointerArgs,
	TestingPointArgs,
	TestingSelectorArgs,
	TestingTypeArgs,
	TypedResult,
} from "./testing-types";

export function driveCommands(run: Runner) {
	return {
		/** Scroll the element into view, focus it, then click it as a user's pointer would. */
		click: async (args: TestingSelectorArgs) =>
			run<ClickedResult>("click", {
				selector: requireSelector(args),
				label: args?.label,
			}),
		/** Click whatever is painted at a point: the page's own `elementFromPoint`. */
		clickAt: async (args: TestingPointArgs) => {
			const x = args?.x;
			const y = args?.y;
			if (
				typeof x !== "number" ||
				typeof y !== "number" ||
				!Number.isFinite(x) ||
				!Number.isFinite(y)
			) {
				throw new CrustError("bad-request", "testing.clickAt needs numeric { x, y }");
			}
			return run<ClickedResult>("clickAt", { x, y, label: args?.label });
		},
		/** Focus a field and set its value so the framework's own state updates too. */
		type: async (args: TestingTypeArgs) =>
			run<TypedResult>("type", {
				selector: requireSelector(args),
				text: requireText(args),
				label: args?.label,
			}),
		/** One key press through the page: a synthetic event, so no browser default follows it. */
		key: async (args: TestingKeyArgs) => {
			if (typeof args?.key !== "string" || args.key.length === 0) {
				throw new CrustError("bad-request", 'testing.key needs a non-empty "key"');
			}
			const modifiers: TestingModifiers = args.modifiers ?? {};
			return run<KeyResult>("key", {
				key: args.key,
				modifiers,
				label: args.label,
			});
		},
		/** Move the page's own pointer over an element: `mouseover` and `mousemove` on it. */
		hover: async (args: TestingSelectorArgs) =>
			run<HoveredResult>("hover", {
				selector: requireSelector(args),
				label: args?.label,
			}),
		pointerDown: async (args: TestingPointerArgs) => {
			const x = args?.x;
			const y = args?.y;
			if (
				typeof x !== "number" ||
				typeof y !== "number" ||
				!Number.isFinite(x) ||
				!Number.isFinite(y)
			) {
				throw new CrustError("bad-request", "testing.pointerDown needs numeric { x, y }");
			}
			const button = args?.button ?? 0;
			const buttons = args?.buttons ?? (button === 0 ? 1 : button === 2 ? 2 : 4);
			const pointerId = args?.pointerId ?? 1;
			return run<PointerResult>("pointerDown", {
				x,
				y,
				button,
				buttons,
				pointerId,
				...pointerModifiersArg(args?.modifiers, "pointerDown"),
				label: args?.label,
			});
		},
		pointerMove: async (args: TestingPointerArgs) => {
			const x = args?.x;
			const y = args?.y;
			if (
				typeof x !== "number" ||
				typeof y !== "number" ||
				!Number.isFinite(x) ||
				!Number.isFinite(y)
			) {
				throw new CrustError("bad-request", "testing.pointerMove needs numeric { x, y }");
			}
			const button = args?.button ?? 0;
			const buttons = args?.buttons ?? 0;
			const pointerId = args?.pointerId ?? 1;
			const steps = args?.steps;
			if (
				steps !== undefined &&
				(typeof steps !== "number" || !Number.isFinite(steps) || steps < 0)
			) {
				throw new CrustError(
					"bad-request",
					'testing.pointerMove "steps" must be a number >= 0',
				);
			}
			return run<PointerResult>("pointerMove", {
				x,
				y,
				button,
				buttons,
				pointerId,
				...(steps === undefined ? {} : { steps }),
				...pointerModifiersArg(args?.modifiers, "pointerMove"),
				label: args?.label,
			});
		},
		pointerUp: async (args: TestingPointerArgs) => {
			const x = args?.x;
			const y = args?.y;
			if (
				typeof x !== "number" ||
				typeof y !== "number" ||
				!Number.isFinite(x) ||
				!Number.isFinite(y)
			) {
				throw new CrustError("bad-request", "testing.pointerUp needs numeric { x, y }");
			}
			const button = args?.button ?? 0;
			const buttons = args?.buttons ?? 0;
			const pointerId = args?.pointerId ?? 1;
			return run<PointerResult>("pointerUp", {
				x,
				y,
				button,
				buttons,
				pointerId,
				...pointerModifiersArg(args?.modifiers, "pointerUp"),
				label: args?.label,
			});
		},
		drag: async (args: TestingDragArgs) => {
			const from = args?.from;
			const to = args?.to;
			if (
				!from ||
				typeof from.x !== "number" ||
				typeof from.y !== "number" ||
				!Number.isFinite(from.x) ||
				!Number.isFinite(from.y) ||
				!to ||
				typeof to.x !== "number" ||
				typeof to.y !== "number" ||
				!Number.isFinite(to.x) ||
				!Number.isFinite(to.y)
			) {
				throw new CrustError(
					"bad-request",
					"testing.drag needs { from: {x,y}, to: {x,y} }",
				);
			}
			const steps = args?.steps ?? 10;
			if (typeof steps !== "number" || !Number.isFinite(steps) || steps < 0) {
				throw new CrustError("bad-request", 'testing.drag "steps" must be a number >= 0');
			}
			const button = args?.button ?? 0;
			return run<DragResult>("drag", {
				from: { x: from.x, y: from.y },
				to: { x: to.x, y: to.y },
				steps,
				button,
				...pointerModifiersArg(args?.modifiers, "drag"),
				label: args?.label,
			});
		},
	};
}
