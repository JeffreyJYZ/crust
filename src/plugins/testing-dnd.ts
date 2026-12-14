/**
 * `testing.dragEnter` / `dragOver` / `dragLeave` / `drop`: a real `DragEvent` with a real
 * `DataTransfer` at a point in the page.
 *
 * Each file entry becomes one `File` on the transfer's `items`, so a drop zone's own handler reads
 * `event.dataTransfer.files` exactly as it would for a human drag. Nothing leaves the page: no
 * CGEvent, no cursor move, no Accessibility grant. The answer is what the page decided, its
 * `defaultPrevented` and the element under the point with its `data-*` attributes, so a visual
 * state is assertable without a screenshot.
 *
 * A directory cannot be synthesised: `items.add` takes a `File`, and no browser API constructs a
 * `FileSystemDirectoryEntry`.
 */

import { CrustError } from "../bridge/errors";
import type {
	DragEventName,
	DragEventResult,
	TestingDragCommands,
	TestingDragEventArgs,
	TestingDragFile,
} from "./testing-dnd-types";
import { wrap } from "./testing-page-prelude.ts";
import type { Runner } from "./testing-run";

/** The DOM type each command dispatches. */
const DOM_TYPES: Record<DragEventName, string> = {
	dragEnter: "dragenter",
	dragOver: "dragover",
	dragLeave: "dragleave",
	drop: "drop",
};

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

function point(value: unknown, key: string, command: string): number {
	if (typeof value !== "number" || !Number.isFinite(value)) {
		throw new CrustError(
			"bad-request",
			`testing.${command} needs numeric { x, y }, got ${key} ${JSON.stringify(value)}`,
		);
	}
	return value;
}

/** Whitespace is tolerated and stripped; anything else that is not base64 is refused by name. */
function base64Of(value: unknown, command: string, index: number): string {
	if (value === undefined) return "";
	if (typeof value !== "string") {
		throw new CrustError(
			"bad-request",
			`testing.${command}: files[${index}].base64 must be a string, got ${JSON.stringify(value)}`,
		);
	}
	const compact = value.replace(/\s+/g, "");
	if (!BASE64.test(compact) || compact.length % 4 !== 0) {
		throw new CrustError(
			"bad-request",
			`testing.${command}: files[${index}].base64 is not valid base64`,
		);
	}
	return compact;
}

/** The file list, each entry checked before any script reaches a page. */
export function readDragFiles(files: unknown, command: string): TestingDragFile[] {
	if (files === undefined) return [];
	if (!Array.isArray(files)) {
		throw new CrustError(
			"bad-request",
			`testing.${command}: "files" must be an array, got ${JSON.stringify(files)}`,
		);
	}
	return files.map((entry, index) => {
		if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
			throw new CrustError(
				"bad-request",
				`testing.${command}: files[${index}] must be an object { name, type?, base64? }`,
			);
		}
		const raw = entry as Record<string, unknown>;
		if (typeof raw.name !== "string" || raw.name.length === 0) {
			throw new CrustError(
				"bad-request",
				`testing.${command}: files[${index}].name must be a non-empty string`,
			);
		}
		if (raw.type !== undefined && typeof raw.type !== "string") {
			throw new CrustError(
				"bad-request",
				`testing.${command}: files[${index}].type must be a string, got ${JSON.stringify(raw.type)}`,
			);
		}
		const file: TestingDragFile = { name: raw.name };
		if (raw.type !== undefined) file.type = raw.type;
		if (raw.base64 !== undefined) file.base64 = base64Of(raw.base64, command, index);
		return file;
	});
}

/** The point and files one drag command carries, or the refusal naming the bad key. */
export function requireDragEvent(
	command: DragEventName,
	args: TestingDragEventArgs | undefined,
): { x: number; y: number; files: TestingDragFile[] } {
	return {
		x: point(args?.x, "x", command),
		y: point(args?.y, "y", command),
		files: readDragFiles(args?.files, command),
	};
}

/**
 * The page-side script: build the transfer, dispatch the event, answer what the page decided.
 * Undefined for a name that is not one of the four, so the script registry routes by name.
 */
export function dragEventScript(name: string, args: Record<string, unknown>): string | undefined {
	const domType = DOM_TYPES[name as DragEventName];
	if (domType === undefined) return undefined;
	const x = Number(args.x);
	const y = Number(args.y);
	const files = JSON.stringify(args.files ?? []);
	const body = `var pointX = ${x}, pointY = ${y};
var target = document.elementFromPoint(pointX, pointY);
if (!target) fail("not-found", "nothing is painted at " + pointX + "," + pointY);
var transfer = new DataTransfer();
var entries = ${files};
for (var index = 0; index < entries.length; index++) {
	var entry = entries[index];
	var binary = atob(entry.base64 || "");
	var bytes = new Uint8Array(binary.length);
	for (var offset = 0; offset < binary.length; offset++) bytes[offset] = binary.charCodeAt(offset);
	transfer.items.add(new File([bytes], entry.name, { type: entry.type || "" }));
}
var event = new DragEvent("${domType}", {
	bubbles: true,
	cancelable: true,
	clientX: pointX,
	clientY: pointY,
	dataTransfer: transfer
});
target.dispatchEvent(event);
var all = attributesOf(target);
var data = {};
for (var attribute in all) {
	if (attribute.indexOf("data-") === 0) data[attribute] = all[attribute];
}
return JSON.stringify({
	ok: true,
	type: event.type,
	defaultPrevented: event.defaultPrevented,
	target: { tag: target.tagName, id: target.id, class: String(target.className), data: data },
	files: transfer.files ? transfer.files.length : entries.length
});`;
	return wrap(body);
}

export function dndCommands(run: Runner): TestingDragCommands {
	const command = (name: DragEventName) => async (args: TestingDragEventArgs) =>
		run<DragEventResult>(name, { ...requireDragEvent(name, args), label: args?.label });
	return {
		dragEnter: command("dragEnter"),
		dragOver: command("dragOver"),
		dragLeave: command("dragLeave"),
		drop: command("drop"),
	};
}
