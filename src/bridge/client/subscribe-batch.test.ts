/**
 * 8.1.3: the content-world path asked for events one dispatch at a time.
 *
 * Every `attach` sent its own `crust:sub` carrying the whole asked set, and the content world re-walked
 * all of them each time, O(n²) messages and work for a page that attaches 20 listeners at startup.
 * Asks are now batched per tick and carry only the names added since the last flush.
 *
 * Measured on the invoke half directly: no bridge, no AppKit, a document stub and a counting
 * dispatcher.
 */
import { describe, expect, test } from "bun:test";

import { installInvoke } from "./invoke.ts";
import { installReviver } from "./reviver.ts";
import { subscribeBatch } from "./subscribe-batch.ts";

/** A document that records every `crust:sub` payload this world sent. */
function page(): {
	scope: Record<string, any>;
	sent: string[][];
	events: Array<{ type: string; detail: string }>;
} {
	const sent: string[][] = [];
	const events: Array<{ type: string; detail: string }> = [];
	const listeners = new Map<string, Array<(event: any) => void>>();
	const scope = {
		crustInvoke: async () => ({ ok: true, result: null }),
		document: {
			addEventListener: (name: string, fn: (event: any) => void) => {
				const list = listeners.get(name) ?? [];
				list.push(fn);
				listeners.set(name, list);
			},
			dispatchEvent: (event: any) => {
				events.push({ type: event.type, detail: event.detail });
				if (event.type === "crust:sub") sent.push(JSON.parse(event.detail));
				for (const fn of listeners.get(event.type) ?? []) fn(event);
				return true;
			},
		},
		CustomEvent: class {
			readonly type: string;
			readonly detail: string;
			constructor(type: string, init?: { detail?: string }) {
				this.type = type;
				this.detail = init?.detail ?? "";
			}
		},
		queueMicrotask: (fn: () => void) => queueMicrotask(fn),
	};
	return { scope, sent, events };
}

function attachMany(count: number): { sent: string[][] } {
	const { scope, sent } = page();
	const call = installInvoke(
		scope,
		"http://127.0.0.1:1",
		undefined,
		undefined,
		() => {},
		() => {},
		installReviver,
		subscribeBatch,
	);
	for (let index = 0; index < count; index++) call.attach(`evt:${index}`);
	return { sent };
}

describe("content-world subscriptions", () => {
	test("a startup burst is one message carrying every name", async () => {
		const { sent } = attachMany(20);
		await new Promise((resolve) => queueMicrotask(() => resolve(undefined)));
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(sent).toHaveLength(1);
		expect(sent[0]).toHaveLength(20);
	});

	test("a later attach sends only the name it added", async () => {
		const { scope, sent } = page();
		const call = installInvoke(
			scope,
			"http://127.0.0.1:1",
			undefined,
			undefined,
			() => {},
			() => {},
			installReviver,
			subscribeBatch,
		);
		call.attach("evt:first");
		await new Promise((resolve) => setTimeout(resolve, 0));
		sent.length = 0;
		call.attach("evt:second");
		await new Promise((resolve) => setTimeout(resolve, 0));
		// The second message must not repeat the first name: that is the O(n²) the fix removes.
		expect(sent).toEqual([["evt:second"]]);
	});

	test("attaching the same name twice sends nothing the second time", async () => {
		const { scope, sent } = page();
		const call = installInvoke(
			scope,
			"http://127.0.0.1:1",
			undefined,
			undefined,
			() => {},
			() => {},
			installReviver,
			subscribeBatch,
		);
		call.attach("evt:once");
		await new Promise((resolve) => setTimeout(resolve, 0));
		sent.length = 0;
		call.attach("evt:once");
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(sent).toEqual([]);
	});

	test("the last detach sends crust:unsub and a later listen re-attaches", async () => {
		const { scope, events } = page();
		const call = installInvoke(
			scope,
			"http://127.0.0.1:1",
			undefined,
			undefined,
			() => {},
			() => {},
			installReviver,
			subscribeBatch,
		);
		const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
		const verbs = () => events.map((event) => event.type);
		const payloads = (type: string) =>
			events.filter((event) => event.type === type).map((event) => JSON.parse(event.detail));

		call.attach("tick");
		await tick();
		expect(verbs()).toEqual(["crust:sub"]);
		expect(payloads("crust:sub")).toEqual([["tick"]]);

		call.detach("tick");
		await tick();
		expect(payloads("crust:unsub")).toEqual([["tick"]]);

		events.length = 0;
		call.attach("tick");
		await tick();
		expect(verbs()).toEqual(["crust:sub"]);
		expect(payloads("crust:sub")).toEqual([["tick"]]);
	});

	test("detach then re-attach in one tick leaves one subscription", async () => {
		const { scope, events } = page();
		const call = installInvoke(
			scope,
			"http://127.0.0.1:1",
			undefined,
			undefined,
			() => {},
			() => {},
			installReviver,
			subscribeBatch,
		);
		call.detach("tick");
		call.attach("tick");
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(events.map((event) => event.type)).toEqual(["crust:sub"]);
	});
});
