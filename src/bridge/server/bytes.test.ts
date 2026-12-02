/**
 * Finding 25 on the encoder side: a walk capped at depth 1 left a BLOB in `rows[0][column]` as a
 * `Uint8Array`, which `JSON.stringify` turned into an object of numeric keys. The walk is now
 * recursive but bounded, so neither nesting nor a cyclic result can stall the bridge.
 */

import { expect, test } from "bun:test";

import { BYTES_KEY, encodeResult, MAX_DEPTH, MAX_NODES } from "./bytes.ts";
import { PNG } from "./fixtures.ts";

test("a BLOB two levels down is tagged, and a plain result is left byte-identical", () => {
	const blob = { ok: true, rows: [{ blob: PNG }], row: { blob: PNG } };
	const encoded = encodeResult(blob) as any;
	expect(encoded.rows[0].blob[BYTES_KEY]).toBe(Buffer.from(PNG).toString("base64"));
	expect(encoded.row.blob[BYTES_KEY]).toBe(Buffer.from(PNG).toString("base64"));
	expect(encodeResult({ hello: "world" })).toEqual({ hello: "world" });
});

test("a tagged key that is real data stays data at every depth", () => {
	const payload = { [BYTES_KEY]: "not-bytes", inner: { blob: PNG } };
	const encoded = encodeResult({ outer: { payload } }) as any;
	expect(encoded.outer.payload.__crustLiteral[BYTES_KEY]).toBe("not-bytes");
	expect(encoded.outer.payload.__crustLiteral.inner.blob[BYTES_KEY]).toBe(
		Buffer.from(PNG).toString("base64"),
	);
});

test("a cycle is broken instead of recursing forever", () => {
	const cyclic: Record<string, unknown> = { name: "root" };
	cyclic.self = cyclic;
	const encoded = encodeResult(cyclic) as any;
	expect(encoded.self).toBeNull();
	expect(() => JSON.stringify(encoded)).not.toThrow();
});

test("depth and node bounds stop the walk at explicit limits", () => {
	const deep: any = {};
	let cursor = deep;
	for (let at = 0; at < MAX_DEPTH + 4; at++) {
		cursor.next = {};
		cursor = cursor.next;
	}
	cursor.blob = PNG;
	const encoded = JSON.stringify(encodeResult(deep));
	expect(encoded).not.toContain(BYTES_KEY);

	const wide: unknown[] = Array.from({ length: MAX_NODES + 2 }, () => 1);
	wide[MAX_NODES + 1] = PNG;
	const capped = encodeResult(wide) as unknown[];
	expect(capped[MAX_NODES + 1]).toBe(PNG);
});
