/**
 * Finding 23 residual: the isolated world releases a relayed event on `crust:unsub`.
 * The injected source runs against a counting EventSource and a shared document stub, so the
 * measurement needs no bridge and no AppKit.
 */
import { describe, expect, test } from "bun:test";

import { CONTENT_WORLD_SOURCE } from "./content-world-isolated-source.ts";

type FrameListener = (message: { data: string }) => void;

class FakeEventSource {
	static all: FakeEventSource[] = [];
	readonly listeners = new Map<string, FrameListener[]>();
	readonly added: string[] = [];
	readonly removed: string[] = [];
	closed = 0;
	onerror: (() => void) | null = null;

	constructor(readonly url: string) {
		FakeEventSource.all.push(this);
	}
	addEventListener(name: string, fn: FrameListener): void {
		this.added.push(name);
		const list = this.listeners.get(name) ?? [];
		list.push(fn);
		this.listeners.set(name, list);
	}
	removeEventListener(name: string, fn: FrameListener): void {
		this.removed.push(name);
		const list = this.listeners.get(name) ?? [];
		const at = list.indexOf(fn);
		if (at >= 0) list.splice(at, 1);
		if (list.length === 0) this.listeners.delete(name);
	}
	close(): void {
		this.closed++;
	}
	dispatch(name: string, data: unknown): void {
		for (const fn of this.listeners.get(name) ?? []) fn({ data: JSON.stringify(data) });
	}
	count(name: string): number {
		return (this.listeners.get(name) ?? []).length;
	}
}

interface World {
	fire(type: string, detail: unknown): void;
	current(): FakeEventSource;
	readonly seen: Array<{ event: string; data: unknown }>;
}

function world(): World {
	FakeEventSource.all = [];
	const listeners = new Map<string, Array<(event: any) => void>>();
	const seen: Array<{ event: string; data: unknown }> = [];
	const doc = {
		addEventListener(name: string, fn: (event: any) => void) {
			const list = listeners.get(name) ?? [];
			list.push(fn);
			listeners.set(name, list);
		},
		dispatchEvent(event: any) {
			for (const fn of listeners.get(event.type) ?? []) fn(event);
			return true;
		},
	};
	doc.addEventListener("crust:evt", (event: any) => {
		seen.push(JSON.parse(event.detail));
	});
	const location = {
		origin: "http://127.0.0.1:1",
		search: "?token=t",
		href: "http://127.0.0.1:1/?token=t",
	};
	const history = { state: null, replaceState: () => {} };
	const CustomEvent = class {
		readonly type: string;
		readonly detail: string;
		constructor(type: string, init?: { detail?: string }) {
			this.type = type;
			this.detail = init?.detail ?? "";
		}
	};
	const factory = new Function(
		"location",
		"document",
		"fetch",
		"EventSource",
		"history",
		"CustomEvent",
		CONTENT_WORLD_SOURCE,
	);
	factory(location, doc, () => {}, FakeEventSource, history, CustomEvent);
	return {
		fire(type, detail) {
			doc.dispatchEvent(new CustomEvent(type, { detail: JSON.stringify(detail) }));
		},
		current() {
			return FakeEventSource.all[FakeEventSource.all.length - 1]!;
		},
		seen,
	};
}

describe("content-world unsubscribe", () => {
	test("unsub removes the relay and closes the stream on the last name", () => {
		const w = world();
		w.fire("crust:sub", ["tick"]);
		const stream = w.current();
		expect(stream.count("tick")).toBe(1);
		expect(stream.closed).toBe(0);

		w.fire("crust:unsub", ["tick"]);
		expect(stream.count("tick")).toBe(0);
		expect(stream.removed).toEqual(["tick"]);
		expect(stream.closed).toBe(1);
		stream.dispatch("tick", { n: 1 });
		expect(w.seen).toEqual([]);
	});

	test("an already released name is a no-op and a later sub re-attaches", () => {
		const w = world();
		w.fire("crust:sub", ["tick"]);
		const first = w.current();
		w.fire("crust:unsub", ["tick"]);

		expect(() => w.fire("crust:unsub", ["tick"])).not.toThrow();
		expect(first.closed).toBe(1);
		expect(first.removed.filter((name) => name === "tick")).toHaveLength(1);

		w.fire("crust:sub", ["tick"]);
		const second = w.current();
		expect(FakeEventSource.all).toHaveLength(2);
		expect(second.count("tick")).toBe(1);
		second.dispatch("tick", { n: 2 });
		expect(w.seen).toEqual([{ event: "tick", data: '{"n":2}' }]);
	});

	test("one name stays relayed while another is released", () => {
		const w = world();
		w.fire("crust:sub", ["tick", "tock"]);
		const stream = w.current();

		w.fire("crust:unsub", ["tick"]);
		expect(stream.closed).toBe(0);
		expect(stream.count("tick")).toBe(0);
		expect(stream.count("tock")).toBe(1);
		stream.dispatch("tock", { ok: true });
		expect(w.seen).toEqual([{ event: "tock", data: '{"ok":true}' }]);
	});
});
