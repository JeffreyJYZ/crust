/**
 * The drag-and-drop and eval verbs of `crust/test` against a recording stub connection: the
 * argument shapes the shipped plugin declares, and the label defaulting.
 */

import { describe, expect, test } from "bun:test";

import { createTestPage } from "./page.ts";

interface Recorded {
	plugin: string;
	command: string;
	args: unknown;
}

function stubConnection() {
	const calls: Recorded[] = [];
	const connection = {
		label: "main",
		invoke: async <T>(plugin: string, command: string, args?: unknown): Promise<T> => {
			calls.push({ plugin, command, args });
			return { ok: true } as T;
		},
	};
	return { calls, connection };
}

describe("drag and eval verbs", () => {
	test("each drag verb sends its point, files and label", async () => {
		const { calls, connection } = stubConnection();
		const page = createTestPage(connection);
		const files = [{ name: "a.txt", type: "text/plain", base64: "YQ==" }];
		await page.drive.dragEnter(10, 20, { files });
		await page.drive.dragOver(10, 20);
		await page.drive.dragLeave(10, 20);
		await page.drive.drop(10, 20, { files, label: "other" });
		expect(calls).toEqual([
			{
				plugin: "testing",
				command: "dragEnter",
				args: { x: 10, y: 20, files, label: "main" },
			},
			{ plugin: "testing", command: "dragOver", args: { x: 10, y: 20, label: "main" } },
			{ plugin: "testing", command: "dragLeave", args: { x: 10, y: 20, label: "main" } },
			{ plugin: "testing", command: "drop", args: { x: 10, y: 20, files, label: "other" } },
		]);
	});

	test("eval forwards awaitPromise only when given", async () => {
		const { calls, connection } = stubConnection();
		const page = createTestPage(connection);
		await page.drive.eval("1 + 1");
		await page.drive.eval("fetch('/x')", { awaitPromise: true, label: "other" });
		expect(calls).toEqual([
			{ plugin: "testing", command: "eval", args: { expression: "1 + 1", label: "main" } },
			{
				plugin: "testing",
				command: "eval",
				args: { expression: "fetch('/x')", awaitPromise: true, label: "other" },
			},
		]);
	});
});
