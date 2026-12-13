/**
 * `testing.pointer*` and `testing.drag` page-side scripts.
 *
 * Every event stays inside the page: PointerEvent and MouseEvent dispatched on the element under the
 * point, so nothing posts a CGEvent and the human's cursor never moves.
 */
import { wrap } from "./testing-page-prelude.ts";

const json = (value: unknown): string => JSON.stringify(value);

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
	const body = `${pointTarget(x, y)}
var init = { bubbles: true, cancelable: true, clientX: ${x}, clientY: ${y}, button: ${button}, buttons: ${buttons}, pointerId: ${pointerId}, pointerType: "mouse" };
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
	const body = `${pointTarget(x, y)}
var init = { bubbles: true, cancelable: true, clientX: ${x}, clientY: ${y}, button: ${button}, buttons: ${buttons}, pointerId: ${pointerId}, pointerType: "mouse" };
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
	const body = `${pointTarget(x, y)}
var init = { bubbles: true, cancelable: true, clientX: ${x}, clientY: ${y}, button: ${button}, buttons: ${buttons}, pointerId: ${pointerId}, pointerType: "mouse" };
target.dispatchEvent(new PointerEvent("pointerup", init));
target.dispatchEvent(new MouseEvent("mouseup", init));
return JSON.stringify({ ok: true, up: true });`;
	return wrap(body);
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
	let body = `var fromX = ${fx}, fromY = ${fy}, toX = ${tx}, toY = ${ty};
var steps = ${steps};
var button = ${button}, buttons = ${buttons}, pointerId = ${pointerId};
var downTarget = document.elementFromPoint(fromX, fromY);
if (!downTarget) fail("not-found", "nothing is painted at " + fromX + "," + fromY);
var downInit = { bubbles: true, cancelable: true, clientX: fromX, clientY: fromY, button: button, buttons: buttons, pointerId: pointerId, pointerType: "mouse" };
downTarget.dispatchEvent(new PointerEvent("pointerdown", downInit));
downTarget.dispatchEvent(new MouseEvent("mousedown", downInit));
for (var i = 1; i <= steps; i++) {
  var progress = steps > 0 ? i / (steps + 1) : 1;
  var mx = fromX + (toX - fromX) * progress;
  var my = fromY + (toY - fromY) * progress;
  var moveTarget = document.elementFromPoint(mx, my) || downTarget;
  var moveInit = { bubbles: true, cancelable: true, clientX: mx, clientY: my, button: button, buttons: buttons, pointerId: pointerId, pointerType: "mouse" };
  moveTarget.dispatchEvent(new PointerEvent("pointermove", moveInit));
  moveTarget.dispatchEvent(new MouseEvent("mousemove", moveInit));
}
var upTarget = document.elementFromPoint(toX, toY) || downTarget;
var upInit = { bubbles: true, cancelable: true, clientX: toX, clientY: toY, button: button, buttons: 0, pointerId: pointerId, pointerType: "mouse" };
upTarget.dispatchEvent(new PointerEvent("pointerup", upInit));
upTarget.dispatchEvent(new MouseEvent("mouseup", upInit));
return JSON.stringify({ ok: true, dragged: true });`;
	return wrap(body);
}