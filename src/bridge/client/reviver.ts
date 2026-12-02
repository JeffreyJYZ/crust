/**
 * The byte-tagging reviver, split out of `installInvoke` for the 200-line cap. Like every client
 * half it is injected with `Function.prototype.toString()`, so all runtime code stays in this
 * function, the limits are literals here, and nothing is read from module scope.
 */

/** Revive one tagged result, with the same recursive walk and bounds as the server encoder. */
export type Revive = (value: any, depth: number) => any;

export function installReviver(_scope: Record<string, any>): Revive {
	const MAX_DEPTH = 32;
	const MAX_NODES = 20_000;
	// A binary result arrives tagged `{ __crustBytes: base64 }`; a data object that carried a tag
	// key arrives as `{ __crustLiteral: … }` and is walked as data, not read as a tag.
	const put = (out: any, key: string, value: any) => {
		Object.defineProperty(out, key, {
			value,
			enumerable: true,
			writable: true,
			configurable: true,
		});
	};
	const walk = (
		value: any,
		depth: number,
		ancestors: Set<any>,
		budget: { nodes: number },
	): any => {
		if (++budget.nodes > MAX_NODES || depth > MAX_DEPTH) return value;
		if (value === null || typeof value !== "object") return value;
		if (ancestors.has(value)) return null;
		ancestors.add(value);
		try {
			if (
				typeof value.__crustLiteral === "object" &&
				value.__crustLiteral !== null &&
				!Array.isArray(value.__crustLiteral)
			) {
				// Real data that merely carried a tag key. Walk its values as data at every depth.
				const literal = value.__crustLiteral;
				const out: any = {};
				for (const key of Object.keys(literal))
					put(out, key, walk(literal[key], depth + 1, ancestors, budget));
				return out;
			}
			if (typeof value.__crustBytes === "string") {
				return Uint8Array.from(atob(value.__crustBytes), (char) => char.charCodeAt(0));
			}
			const out: any = Array.isArray(value) ? [] : {};
			for (const key of Object.keys(value))
				put(out, key, walk(value[key], depth + 1, ancestors, budget));
			return out;
		} finally {
			ancestors.delete(value);
		}
	};
	return (value: any, depth: number): any => walk(value, depth, new Set<any>(), { nodes: 0 });
}
