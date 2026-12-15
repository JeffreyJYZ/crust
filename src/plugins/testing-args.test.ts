/**
 * `answered()` must not turn a malformed success into a typed result. `{}` and `{ ok: true }` used to
 * pass through any command because only `ok !== false` was checked, so a caller could read fields
 * the page never sent. A success now needs `ok === true` and every field its result type promises.
 */

import { describe, expect, test } from "bun:test";

import { answered } from "./testing-args.ts";

describe("answered() rejects malformed success objects", () => {
	test("an empty object is not a success", () => {
		expect(answered("query", "{}")).toMatchObject({ ok: false, code: "handler-error" });
	});

	test("ok:true without the query fields is refused and names the field", () => {
		const answer = answered("query", '{"ok":true}');
		expect(answer).toMatchObject({ ok: false, code: "handler-error" });
		expect("message" in answer && answer.message).toContain("exists");
	});

	test("a non-boolean ok is refused even with otherwise complete fields", () => {
		const answer = answered("click", '{"ok":"yes","clicked":true,"verified":true}');
		expect(answer).toMatchObject({ ok: false, code: "handler-error" });
	});

	test("missing fields are refused per command", () => {
		expect(answered("click", '{"ok":true}')).toMatchObject({
			ok: false,
			code: "handler-error",
		});
		expect(answered("type", '{"ok":true}')).toMatchObject({ ok: false, code: "handler-error" });
		expect(answered("scroll", '{"ok":true,"x":1}')).toMatchObject({
			ok: false,
			code: "handler-error",
		});
		expect(answered("drop", '{"ok":true}')).toMatchObject({ ok: false, code: "handler-error" });
	});

	test("a well-formed answer still passes through unchanged", () => {
		const raw = {
			ok: true,
			exists: true,
			visible: true,
			rect: { x: 0, y: 0, width: 4, height: 5 },
			text: "hello",
			value: null,
			attributes: {},
			fake: true,
		} as const;
		expect(answered("query", JSON.stringify(raw))).toEqual(raw);
	});

	test("an ok:false refusal keeps its code, message and fake mark", () => {
		expect(
			answered("query", '{"ok":false,"code":"not-found","message":"none","fake":true}'),
		).toEqual({ ok: false, code: "not-found", message: "none", fake: true });
	});
});
