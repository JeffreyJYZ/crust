/**
 * The typed page verbs of `crust/test`, against a recording stub
 * connection: argument shapes are the shipped plugin's, and
 * `waitForText` polls through an injected sleep.
 */

import { describe, expect, test } from "bun:test";

import { createTestPage } from "./page.ts";

interface Recorded {
	plugin: string;
	command: string;
	args: unknown;
}

function stubConnection(respond?: (call: Recorded) => unknown) {
	const calls: Recorded[] = [];
	const connection = {
		label: "main",
		closed: false,
		invoke: async <T>(plugin: string, command: string, args?: unknown): Promise<T> => {
			const call = { plugin, command, args };
			calls.push(call);
			return (respond?.(call) ?? { ok: true }) as T;
		},
		close: () => {
			connection.closed = true;
		},
		page: (_label: string) => connection,
	};
	return { calls, connection };
}

const queryAnswer = (text: string) => ({
	ok: true,
	exists: true,
	visible: true,
	rect: { x: 0, y: 0, width: 10, height: 10 },
	text,
	value: null,
	attributes: {},
});

describe("createTestPage", () => {
	test("drive verbs send the shipped plugin argument shapes", async () => {
		const { calls, connection } = stubConnection();
		const page = createTestPage(connection);

		await page.click("#answer");
		await page.clickAt(20, 30);
		await page.type("#name", "crust");
		await page.key("Enter", { modifiers: { shift: true } });
		await page.hover("#answer");
		await page.scroll({ to: "bottom" });
		await page.query("#status");
		await page.waitFor("#answer", { timeoutMs: 250 });
		await page.console({ since: 42 });

		expect(calls).toEqual([
			{ plugin: "testing", command: "click", args: { selector: "#answer", label: "main" } },
			{ plugin: "testing", command: "clickAt", args: { x: 20, y: 30, label: "main" } },
			{
				plugin: "testing",
				command: "type",
				args: { selector: "#name", text: "crust", label: "main" },
			},
			{
				plugin: "testing",
				command: "key",
				args: { key: "Enter", modifiers: { shift: true }, label: "main" },
			},
			{ plugin: "testing", command: "hover", args: { selector: "#answer", label: "main" } },
			{ plugin: "testing", command: "scroll", args: { to: "bottom", label: "main" } },
			{ plugin: "testing", command: "query", args: { selector: "#status", label: "main" } },
			{
				plugin: "testing",
				command: "waitFor",
				args: { selector: "#answer", timeoutMs: 250, label: "main" },
			},
			{ plugin: "testing", command: "console", args: { since: 42, label: "main" } },
		]);
	});

	test("pointer verbs forward modifiers when given and omit them when not", async () => {
		const { calls, connection } = stubConnection();
		const page = createTestPage(connection);

		await page.drive.pointerDown(20, 30, { modifiers: ["shift"] });
		await page.drive.pointerMove(20, 30, { modifiers: ["control", "option"], steps: 4 });
		await page.drive.pointerUp(20, 30, {});
		await page.drive.drag({ x: 20, y: 30 }, { x: 60, y: 30 }, { modifiers: ["alt"] });

		expect(calls).toEqual([
			{
				plugin: "testing",
				command: "pointerDown",
				args: { x: 20, y: 30, modifiers: ["shift"], label: "main" },
			},
			{
				plugin: "testing",
				command: "pointerMove",
				args: { x: 20, y: 30, steps: 4, modifiers: ["control", "option"], label: "main" },
			},
			{ plugin: "testing", command: "pointerUp", args: { x: 20, y: 30, label: "main" } },
			{
				plugin: "testing",
				command: "drag",
				args: {
					from: { x: 20, y: 30 },
					to: { x: 60, y: 30 },
					modifiers: ["alt"],
					label: "main",
				},
			},
		]);
	});

	test("capture sends only the label: no prime, no ignoreOcclusion", async () => {
		const { calls, connection } = stubConnection();
		const page = createTestPage(connection);

		await page.capture("main");
		await page.capture();

		expect(calls).toEqual([
			{ plugin: "window", command: "capture", args: { label: "main" } },
			{ plugin: "window", command: "capture", args: { label: "main" } },
		]);
		for (const call of calls) {
			expect(Object.keys(call.args as Record<string, unknown>)).toEqual(["label"]);
		}
	});

	test("waitForText polls, sleeps through the injected sleep and succeeds on the third attempt", async () => {
		const texts = ["asking the backend…", "asking the backend…", "hello crust"];
		let attempt = 0;
		const { calls, connection } = stubConnection(() => queryAnswer(texts[attempt++] ?? ""));
		const sleeps: number[] = [];
		const page = createTestPage(connection, {
			sleep: async (ms) => {
				sleeps.push(ms);
			},
		});

		const answer = await page.waitForText("#answer", "hello crust");
		expect(answer.text).toBe("hello crust");
		expect(calls).toHaveLength(3);
		expect(calls.map((call) => call.command)).toEqual(["query", "query", "query"]);
		expect(sleeps).toEqual([50, 50]);
	});

	test("waitForText times out naming the selector, the text and the last text seen", async () => {
		const { connection } = stubConnection(() => queryAnswer("still asking"));
		const page = createTestPage(connection, { sleep: async () => {} });

		await expect(
			page.waitForText("#answer", "hello crust", { timeoutMs: 100, pollMs: 50 }),
		).rejects.toThrow(
			'crust: #answer never showed "hello crust" within 100 ms (last text "still asking")',
		);
	});

	test("drive and capture views reach the same connection", async () => {
		const { calls, connection } = stubConnection(() => queryAnswer("hello crust"));
		const page = createTestPage(connection, { sleep: async () => {} });

		await page.drive.click("#answer");
		const seen = await page.capture.waitForText("#answer", "hello crust");
		await page.capture("main");
		await page.drive.invoke("testing", "scroll", { to: "top" });

		expect(seen.text).toBe("hello crust");
		expect(calls.map((call) => `${call.plugin}.${call.command}`)).toEqual([
			"testing.click",
			"testing.query",
			"window.capture",
			"testing.scroll",
		]);
	});

	test("close drops the connection without touching the process", async () => {
		const { connection } = stubConnection();
		const page = createTestPage(connection);
		page.close();
		expect(connection.closed).toBe(true);
	});
});
