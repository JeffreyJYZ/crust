/**
 * `testing.pointer*` and `testing.drag` page-side scripts.
 *
 * Every event stays inside the page: PointerEvent and MouseEvent dispatched on the element under the
 * point, so nothing posts a CGEvent and the human's cursor never moves.
 */
import { CrustError } from "../bridge/errors";
import { wrap } from "./testing-page-prelude.ts";

const json = (value: unknown): string => JSON.stringify(value);

/** The four modifier booleans a dispatched pointer event carries; every flag false by default. */
export interface PointerModifierFlags {
	shift: boolean;
	meta: boolean;
	ctrl: boolean;
	alt: boolean;
}

const MODIFIER_ALIASES: Record<string, keyof PointerModifierFlags> = {
	shift: "shift",
	meta: "meta",
	ctrl: "ctrl",
	alt: "alt",
	control: "ctrl",
	option: "alt",
};

/**
 * Resolve a `modifiers` argument to its flags. An unknown name is refused by name rather than
 * silently dropped: a dropped modifier is a test that passes while asserting nothing.
 */
export function resolvePointerModifiers(modifiers: unknown, command: string): PointerModifierFlags {
	const flags: PointerModifierFlags = { shift: false, meta: false, ctrl: false, alt: false };
	if (modifiers === undefined) return flags;
	if (!Array.isArray(modifiers)) {
		throw new CrustError(
			"bad-request",
			`testing.${command}: "modifiers" must be an array of "shift", "meta", "ctrl", "alt" ` +
				`("control" and "option" are accepted), got ${JSON.stringify(modifiers)}`,
		);
	}
	for (const name of modifiers) {
		const flag = typeof name === "string" ? MODIFIER_ALIASES[name] : undefined;
		if (flag === undefined) {
			throw new CrustError(
				"bad-request",
				`testing.${command}: unknown modifier ${JSON.stringify(name)}; ` +
					'expected "shift", "meta", "ctrl", "alt" ("control" and "option" are accepted)',
			);
		}
		flags[flag] = true;
	}
	return flags;
}

/**
 * The spread a drive command adds for its `modifiers`: absent stays absent, present is validated
 * (unknown names refuse here) and canonicalised, so aliases never reach the page script.
 */
export function pointerModifiersArg(
	modifiers: unknown,
	command: string,
): { modifiers: ("shift" | "meta" | "ctrl" | "alt")[] } | Record<string, never> {
	if (modifiers === undefined) return {};
	const flags = resolvePointerModifiers(modifiers, command);
	return { modifiers: (["shift", "meta", "ctrl", "alt"] as const).filter((name) => flags[name]) };
}

/** The modifier fields of one event init object, as page-side source. */
function modifierInit(flags: PointerModifierFlags): string {
	return `shiftKey: ${flags.shift}, metaKey: ${flags.meta}, ctrlKey: ${flags.ctrl}, altKey: ${flags.alt}`;
}

function pointTarget(x: number, y: number): string {
	return `var target = document.elementFromPoint(${x}, ${y});
if (!target) fail("not-found", "nothing is painted at ${x},${y}");`;
}

export function pointerDownScript(args: Record<string, unknown>): string {
	const x = Number(args.x);
	const y = Number(args.y);
	const button = Number(args.button ?? 0);
	const buttons = Number(args.buttons ?? (button === 0 ? 1 : button === 2 ? 2 : 4));
	const pointerId = Number(args.pointerId ?? 1);
	const modifiers = resolvePointerModifiers(args.modifiers, "pointerDown");
	const body = `${pointTarget(x, y)}
var init = { bubbles: true, cancelable: true, clientX: ${x}, clientY: ${y}, button: ${button}, buttons: ${buttons}, pointerId: ${pointerId}, pointerType: "mouse", ${modifierInit(modifiers)} };
target.dispatchEvent(new PointerEvent("pointerdown", init));
target.dispatchEvent(new MouseEvent("mousedown", init));
return JSON.stringify({ ok: true, down: true });`;
	return wrap(body);
}

export function pointerMoveScript(args: Record<string, unknown>): string {
	const x = Number(args.x);
	const y = Number(args.y);
	const button = Number(args.button ?? 0);
	const buttons = Number(args.buttons ?? 0);
	const pointerId = Number(args.pointerId ?? 1);
	const modifiers = resolvePointerModifiers(args.modifiers, "pointerMove");
	const body = `${pointTarget(x, y)}
var init = { bubbles: true, cancelable: true, clientX: ${x}, clientY: ${y}, button: ${button}, buttons: ${buttons}, pointerId: ${pointerId}, pointerType: "mouse", ${modifierInit(modifiers)} };
target.dispatchEvent(new PointerEvent("pointermove", init));
target.dispatchEvent(new MouseEvent("mousemove", init));
return JSON.stringify({ ok: true, moved: true });`;
	return wrap(body);
}

export function pointerUpScript(args: Record<string, unknown>): string {
	const x = Number(args.x);
	const y = Number(args.y);
	const button = Number(args.button ?? 0);
	const buttons = Number(args.buttons ?? 0);
	const pointerId = Number(args.pointerId ?? 1);
	const modifiers = resolvePointerModifiers(args.modifiers, "pointerUp");
	const body = `${pointTarget(x, y)}
var init = { bubbles: true, cancelable: true, clientX: ${x}, clientY: ${y}, button: ${button}, buttons: ${buttons}, pointerId: ${pointerId}, pointerType: "mouse", ${modifierInit(modifiers)} };
target.dispatchEvent(new PointerEvent("pointerup", init));
target.dispatchEvent(new MouseEvent("mouseup", init));
return JSON.stringify({ ok: true, up: true });`;
	return wrap(body);
}

/** Route one pointer script by name, or undefined when the name is not a pointer verb. */
export function pointerScript(name: string, args: Record<string, unknown>): string | undefined {
	if (name === "pointerDown") return pointerDownScript(args);
	if (name === "pointerMove") return pointerMoveScript(args);
	if (name === "pointerUp") return pointerUpScript(args);
	if (name === "drag") return dragScript(args);
	return undefined;
}

export function dragScript(args: Record<string, unknown>): string {
	const from = args.from as { x: number; y: number };
	const to = args.to as { x: number; y: number };
	const fx = Number(from.x);
	const fy = Number(from.y);
	const tx = Number(to.x);
	const ty = Number(to.y);
	const steps = Number(args.steps ?? 10);
	const button = Number(args.button ?? 0);
	const buttons = button === 0 ? 1 : button === 2 ? 2 : 4;
	const pointerId = 1;
	const modifiers = resolvePointerModifiers(args.modifiers, "drag");
	let body = `var fromX = ${fx}, fromY = ${fy}, toX = ${tx}, toY = ${ty};
var steps = ${steps};
var button = ${button}, buttons = ${buttons}, pointerId = ${pointerId};
var downTarget = document.elementFromPoint(fromX, fromY);
if (!downTarget) fail("not-found", "nothing is painted at " + fromX + "," + fromY);
var downInit = { bubbles: true, cancelable: true, clientX: fromX, clientY: fromY, button: button, buttons: buttons, pointerId: pointerId, pointerType: "mouse", ${modifierInit(modifiers)} };
downTarget.dispatchEvent(new PointerEvent("pointerdown", downInit));
downTarget.dispatchEvent(new MouseEvent("mousedown", downInit));
for (var i = 1; i <= steps; i++) {
  var progress = steps > 0 ? i / (steps + 1) : 1;
  var mx = fromX + (toX - fromX) * progress;
  var my = fromY + (toY - fromY) * progress;
  var moveTarget = document.elementFromPoint(mx, my) || downTarget;
  var moveInit = { bubbles: true, cancelable: true, clientX: mx, clientY: my, button: button, buttons: buttons, pointerId: pointerId, pointerType: "mouse", ${modifierInit(modifiers)} };
  moveTarget.dispatchEvent(new PointerEvent("pointermove", moveInit));
  moveTarget.dispatchEvent(new MouseEvent("mousemove", moveInit));
}
var upTarget = document.elementFromPoint(toX, toY) || downTarget;
var upInit = { bubbles: true, cancelable: true, clientX: toX, clientY: toY, button: button, buttons: 0, pointerId: pointerId, pointerType: "mouse", ${modifierInit(modifiers)} };
upTarget.dispatchEvent(new PointerEvent("pointerup", upInit));
upTarget.dispatchEvent(new MouseEvent("mouseup", upInit));
return JSON.stringify({ ok: true, dragged: true });`;
	return wrap(body);
}
