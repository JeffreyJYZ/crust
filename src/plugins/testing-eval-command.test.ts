/**
 * `testing.eval` against the fake page: the value it answers, the promise rule, the serialisable
 * and size refusals, and the argument checks that run before any script reaches the page.
 */

import { describe, expect, test } from "bun:test";

import { createTestingPlugin, setTestingAdapter } from "./testing";
import { testPage } from "./testing-fixture";

const commands = () => createTestingPlugin(testPage().adapter).commands;

describe("eval", () => {
	test("answers the expression's value and marks a fake answer", async () => {
		expect(await commands().eval({ expression: "1 + 1" })).toEqual({
			ok: true,
			value: 2,
			fake: true,
		});
	});

	test("a JSON-able object round trips and undefined answers null", async () => {
		expect(await commands().eval({ expression: "({ a: [1, 'two'], b: null })" })).toEqual({
			ok: true,
			value: { a: [1, "two"], b: null },
			fake: true,
		});
		expect(await commands().eval({ expression: "undefined" })).toEqual({
			ok: true,
			value: null,
			fake: true,
		});
	});

	test("a thrown expression is a typed refusal carrying its message", async () => {
		const answer = await commands().eval({
			expression: "(() => { throw new Error('boom') })()",
		});
		expect(answer).toMatchObject({
			ok: false,
			code: "handler-error",
			error: "boom",
			value: null,
		});
	});

	test("a promise is refused by name unless awaitPromise is set", async () => {
		const refused = await commands().eval({ expression: "Promise.resolve(7)" });
		expect(refused).toMatchObject({
			ok: false,
			code: "bad-request",
			error: expect.stringContaining("awaitPromise"),
		});
		const awaited = await commands().eval({
			expression: "Promise.resolve(7)",
			awaitPromise: true,
		});
		expect(awaited).toMatchObject({ ok: true, value: 7 });
	});

	test("a rejected promise with awaitPromise answers its reason", async () => {
		const answer = await commands().eval({
			expression: "Promise.reject(new Error('nope'))",
			awaitPromise: true,
		});
		expect(answer).toMatchObject({ ok: false, error: "nope" });
	});

	test("a value JSON cannot carry is refused, never half-written", async () => {
		const answer = await commands().eval({
			expression: "(() => { const value = {}; value.self = value; return value; })()",
		});
		expect(answer).toMatchObject({
			ok: false,
			error: expect.stringContaining("not JSON-serialisable"),
		});
	});

	test("an answer over the 64 KiB cap is refused by name", async () => {
		const answer = await commands().eval({ expression: "'x'.repeat(70000)" });
		expect(answer.ok).toBe(false);
		expect("error" in answer && answer.error).toContain("cap");
	});

	test("bad arguments refuse before any script reaches the page", async () => {
		await expect(commands().eval({ expression: "  " })).rejects.toThrow("non-empty");
		await expect(
			commands().eval({ expression: "1", awaitPromise: "yes" as unknown as boolean }),
		).rejects.toThrow("boolean");
	});

	test("no adapter answers not-implemented naming the WebKit call", async () => {
		setTestingAdapter(undefined);
		const answer = await createTestingPlugin().commands.eval({ expression: "1" });
		expect("code" in answer && answer.code).toBe("not-implemented");
		expect("requires" in answer && answer.requires).toContain("evaluateJavaScript");
	});
});
