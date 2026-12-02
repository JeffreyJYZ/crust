/**
 * Binary command results cross the one JSON envelope rather than a second content type: a
 * `Uint8Array` becomes `{ __crustBytes: base64 }` and the page client revives it. A JSON walk is
 * what keeps every non-binary answer byte-identical, which an octet-stream body could not do for a
 * result that is only partly bytes (`clipboard.readImage` answers `{ ok, png }`).
 *
 * The walk is recursive because a database BLOB sits two levels down (`rows[0][column]`), not one.
 * Depth, visited-node count and ancestor cycles are bounded: a result from a handler is data, not a
 * trusted shape, and an unbounded walk turns one command into a hang. A cycle is replaced with
 * `null` — JSON could not carry it anyway — and a value past a limit is left as it was.
 *
 * The tag is a reserved key, so ordinary data must be able to survive carrying it: an object whose
 * own keys include either tag is wrapped as `{ __crustLiteral: <the object> }`, and the page client
 * returns that payload verbatim. Without the escape an `echo` of `{ __crustBytes: "aGVsbG8=" }`
 * comes back as bytes, and a `__proto__` field would set the prototype instead of surviving.
 */

/** The tag the page client looks for. It is a literal there, because that source is serialised. */
export const BYTES_KEY = "__crustBytes";

/** The escape for a real data object that happens to carry a tag key. Also a literal in the client. */
export const LITERAL_KEY = "__crustLiteral";

/** A BLOB in `rows[0][column]` is depth 2; 32 leaves generous room for nested results. */
export const MAX_DEPTH = 32;

/** The walk visits at most this many values, primitives included. */
export const MAX_NODES = 20_000;

function base64(bytes: Uint8Array): string {
	return Buffer.from(bytes).toString("base64");
}

function encode(value: Uint8Array): Record<string, string> {
	return { [BYTES_KEY]: base64(value) };
}

/** Assign without letting a `__proto__` key walk the prototype chain. */
function put(out: Record<string, unknown>, key: string, value: unknown): void {
	Object.defineProperty(out, key, {
		value,
		enumerable: true,
		writable: true,
		configurable: true,
	});
}

interface Budget {
	nodes: number;
}

function walk(value: unknown, depth: number, ancestors: Set<object>, budget: Budget): unknown {
	if (++budget.nodes > MAX_NODES || depth > MAX_DEPTH) return value;
	if (value === null || typeof value !== "object") return value;
	const object = value as object;
	if (ancestors.has(object)) return null;
	ancestors.add(object);
	try {
		if (value instanceof Uint8Array) return encode(value);
		if (Array.isArray(value)) {
			const items = value.map((item) => walk(item, depth + 1, ancestors, budget));
			return items.some((item, index) => item !== value[index]) ? items : value;
		}
		const record = value as Record<string, unknown>;
		const keys = Object.keys(record);
		if (keys.includes(BYTES_KEY) || keys.includes(LITERAL_KEY)) {
			const payload: Record<string, unknown> = {};
			for (const key of keys)
				put(payload, key, walk(record[key], depth + 1, ancestors, budget));
			const out: Record<string, unknown> = {};
			put(out, LITERAL_KEY, payload);
			return out;
		}
		const out: Record<string, unknown> = {};
		let changed = false;
		for (const key of keys) {
			const next = walk(record[key], depth + 1, ancestors, budget);
			put(out, key, next);
			if (next !== record[key]) changed = true;
		}
		return changed ? out : value;
	} finally {
		ancestors.delete(object);
	}
}

export function encodeResult(value: unknown, depth = 0): unknown {
	return walk(value, depth, new Set<object>(), { nodes: 0 });
}
