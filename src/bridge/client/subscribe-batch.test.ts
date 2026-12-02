/**
 * 8.1.3: the content-world path asked for events one dispatch at a time.
 *
 * Every `attach` sent its own `crust:sub` carrying the whole asked set, and the content world re-walked
 * all of them each time — O(n²) messages and work for a page that attaches 20 listeners at startup.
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
function page(): { scope: Record<string, any>; sent: string[][] } {
	const sent: string[][] = [];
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
	return { scope, sent };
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
});
