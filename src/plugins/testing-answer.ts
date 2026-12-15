/**
 * Per-command field checks for a page's JSON success answer.
 *
 * `answered()` used to accept any object whose `ok` was not `false`, so `{}` read as a successful
 * `query` and a caller could branch on fields the page never sent. Every command declares the fields
 * its result type promises; a missing or wrongly typed one becomes a named handler-error instead of
 * a cast. Extra fields such as the fake mark are fine, only the declared ones are required.
 */

type Field =
	| { kind: "boolean" | "number" | "string" | "string|null" | "object" | "array" }
	| { kind: "literal"; value: unknown }
	| { kind: "shape"; fields: Record<string, Field> };

const KIND = {
	boolean: { kind: "boolean" },
	number: { kind: "number" },
	string: { kind: "string" },
	stringOrNull: { kind: "string|null" },
	object: { kind: "object" },
	array: { kind: "array" },
} as const;

const isObject = (value: unknown): value is Record<string, unknown> =>
	value !== null && typeof value === "object" && !Array.isArray(value);

function matches(value: unknown, field: Field): boolean {
	switch (field.kind) {
		case "boolean":
			return typeof value === "boolean";
		case "number":
			return typeof value === "number";
		case "string":
			return typeof value === "string";
		case "string|null":
			return value === null || typeof value === "string";
		case "object":
			return isObject(value);
		case "array":
			return Array.isArray(value);
		case "literal":
			return value === field.value;
		case "shape":
			return (
				isObject(value) &&
				Object.entries(field.fields).every(([name, spec]) => matches(value[name], spec))
			);
	}
}

const RECT = {
	kind: "shape",
	fields: { x: KIND.number, y: KIND.number, width: KIND.number, height: KIND.number },
} as const;

const DRAG_EVENT: Record<string, Field> = {
	type: KIND.string,
	defaultPrevented: KIND.boolean,
	target: {
		kind: "shape",
		fields: { tag: KIND.string, id: KIND.string, class: KIND.string, data: KIND.object },
	},
	files: KIND.number,
};

const SCHEMAS: Record<string, Record<string, Field>> = {
	click: { clicked: KIND.boolean, verified: KIND.boolean },
	clickAt: { clicked: KIND.boolean, verified: KIND.boolean },
	type: { value: KIND.string },
	key: {
		key: KIND.string,
		modifiers: {
			kind: "shape",
			fields: {
				alt: KIND.boolean,
				ctrl: KIND.boolean,
				meta: KIND.boolean,
				shift: KIND.boolean,
			},
		},
		target: KIND.string,
	},
	hover: { hovered: { kind: "literal", value: true } },
	query: {
		exists: KIND.boolean,
		visible: KIND.boolean,
		rect: RECT,
		text: KIND.string,
		value: KIND.stringOrNull,
		attributes: KIND.object,
	},
	console: { hooked: KIND.boolean, entries: KIND.array },
	scroll: { x: KIND.number, y: KIND.number },
	pointerDown: {},
	pointerMove: {},
	pointerUp: {},
	drag: {},
	dragEnter: DRAG_EVENT,
	dragOver: DRAG_EVENT,
	dragLeave: DRAG_EVENT,
	drop: DRAG_EVENT,
};

/** The first field missing or of the wrong type, or undefined when the success is well formed. */
export function malformedField(
	command: string,
	answer: Record<string, unknown>,
): string | undefined {
	const fields = SCHEMAS[command];
	if (fields === undefined) return undefined;
	for (const [name, field] of Object.entries(fields)) {
		if (!matches(answer[name], field)) return `${name} is missing or has the wrong type`;
	}
	return undefined;
}
