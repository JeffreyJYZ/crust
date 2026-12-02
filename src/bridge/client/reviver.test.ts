/**
 * Finding 25 on the page side: the reviver must reach a BLOB in `rows[0][column]`, keep reserved keys
 * as data, and stop at explicit depth, size and cycle limits. `installReviver` is the injected source
 * itself, so this exercises the function a served page receives.
 */

import { expect, test } from "bun:test";

import { installReviver } from "./reviver.ts";
import { BYTES_KEY, LITERAL_KEY, MAX_DEPTH, MAX_NODES } from "../server/bytes.ts";

const revive = installReviver({});
const tag = (bytes: number[]) => ({ [BYTES_KEY]: Buffer.from(bytes).toString("base64") });

test("a tagged BLOB is revived at any depth, inside arrays and objects", () => {
	const result = revive(
		{ ok: true, rows: [{ blob: tag([1, 2, 3]) }], row: { blob: tag([4, 5]) } },
		0,
	);
	expect(result.rows[0].blob).toBeInstanceOf(Uint8Array);
	expect(Array.from(result.rows[0].blob)).toEqual([1, 2, 3]);
	expect(Array.from(result.row.blob)).toEqual([4, 5]);
});

test("a reserved key that is real data survives the literal escape", () => {
	const result = revive(
		{ outer: { [LITERAL_KEY]: { [BYTES_KEY]: "aGVsbG8=", blob: tag([9]) } } },
		0,
	);
	expect(result.outer[BYTES_KEY]).toBe("aGVsbG8=");
	expect(Array.from(result.outer.blob)).toEqual([9]);
});

test("cycles, depth and node limits end the walk", () => {
	const cyclic: any = { name: "root" };
	cyclic.self = cyclic;
	expect(revive(cyclic, 0).self).toBeNull();

	const deep: any = {};
	let cursor = deep;
	for (let at = 0; at < MAX_DEPTH + 4; at++) {
		cursor.next = {};
		cursor = cursor.next;
	}
	cursor.blob = tag([7]);
	let node = revive(deep, 0);
	for (let at = 0; at < MAX_DEPTH + 4; at++) node = node.next;
	expect(node.blob).toEqual(tag([7]));

	const wide: unknown[] = Array.from({ length: MAX_NODES + 2 }, () => 1);
	wide[MAX_NODES + 1] = tag([8]);
	expect(revive(wide, 0)[MAX_NODES + 1]).toEqual(tag([8]));
});
