/**
 * HandlerTable proofs: a late registration resolves a waiting invoke, a wait that never sees one
 * expires into the plain missing-handler answer, and registration is absent-only so no race can
 * swap the handler a command dispatches.
 */

import { describe, expect, test } from "bun:test";
import { CrustError } from "../errors";
import { HandlerTable } from "./handlers.ts";

const nothing = new Map<string, never>();
const noop = () => "noop";

describe("late registration", () => {
	test("a resolve waits for a handler registered later", async () => {
		const table = new HandlerTable(new Map(), 200);
		const handler = () => "pong";
		const waiting = table.resolve("late.ping");
		setTimeout(() => table.register("late.ping", handler), 10);
		expect(await waiting).toBe(handler);
	});

	test("a resolve with no registration expires into undefined after the bound", async () => {
		const table = new HandlerTable(new Map(), 25);
		const started = performance.now();
		expect(await table.resolve("never.arrives")).toBeUndefined();
		expect(performance.now() - started).toBeGreaterThanOrEqual(18);
	});

	test("two waiters are handed the same handler", async () => {
		const table = new HandlerTable(new Map(), 200);
		const first = table.resolve("shared.go");
		const second = table.resolve("shared.go");
		const handler = () => "one";
		table.register("shared.go", handler);
		expect(await first).toBe(handler);
		expect(await second).toBe(handler);
	});

	test("a registration after the wait expired is found by the next resolve", async () => {
		const table = new HandlerTable(new Map(), 10);
		expect(await table.resolve("slow.after")).toBeUndefined();
		const handler = () => "now";
		table.register("slow.after", handler);
		expect(await table.resolve("slow.after")).toBe(handler);
	});

	test("waitMs 0 answers a missing handler at once", async () => {
		const table = new HandlerTable(new Map(), 0);
		const started = performance.now();
		expect(await table.resolve("no.wait")).toBeUndefined();
		expect(performance.now() - started).toBeLessThan(10);
	});
});

describe("absent-only registration", () => {
	test("a duplicate key is refused and the first handler stays", () => {
		const first = () => "first";
		const table = new HandlerTable(new Map([["a.b", first]]));
		expect(() => table.register("a.b", () => "second")).toThrow('duplicate handler "a.b"');
		expect(table.get("a.b")).toBe(first);
	});

	test("the refusal is the bad-request code handlerMap uses at start", () => {
		const table = new HandlerTable(new Map([["a.b", noop]]));
		try {
			table.register("a.b", noop);
			throw new Error("register should have refused");
		} catch (error) {
			expect(error).toBeInstanceOf(CrustError);
			expect((error as CrustError).code).toBe("bad-request");
		}
	});

	test("a key without a dot is refused: it could never be invoked", () => {
		const table = new HandlerTable(nothing as Map<string, never>);
		expect(() => table.register("bare", noop)).toThrow('needs a "plugin.command" form');
	});

	test("a non-function handler is refused", () => {
		const table = new HandlerTable(new Map());
		expect(() => table.register("a.b", "not a function" as unknown as typeof noop)).toThrow(
			"is not a function",
		);
	});
});
