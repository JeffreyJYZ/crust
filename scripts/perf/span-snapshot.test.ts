import { describe, expect, test } from "bun:test";
import type { Conditions } from "./conditions.ts";
import { spanSnapshot } from "./span-snapshot.ts";

const conditions = (): Conditions => ({
	at: "2026-12-09T00:00:00.000Z",
	load: { one: 1, five: 1, fifteen: 1 },
	bunProcesses: 1,
	probePids: [],
});

describe("spanSnapshot", () => {
	test("marks the span start and hands back the pending snapshot", async () => {
		const marks: string[] = [];
		let settle: (value: Conditions) => void = () => {};
		const pending = new Promise<Conditions>((resolve) => {
			settle = resolve;
		});
		const result = spanSnapshot(() => pending, (name) => marks.push(name));
		expect(marks).toEqual(["conditionsDone"]);
		const value = conditions();
		settle(value);
		await expect(result).resolves.toEqual(value);
	});

	test("a snapshot that rejects still rejects for the caller", async () => {
		const result = spanSnapshot(
			() => Promise.reject(new Error("no snapshot")),
			() => undefined,
		);
		await expect(result).rejects.toThrow("no snapshot");
	});
});
