/**
 * Finding 23: unsubscribing the last page listener must drop the transport listener and the asked
 * name. Measured on the injected client with a counting EventSource, no bridge and no AppKit.
 */

import { describe, expect, test } from "bun:test";

import { bootstrapSource } from "../client.ts";

class TrackingEventSource {
	static last: TrackingEventSource | null = null;
	readonly url: string;
	onerror: ((event: unknown) => void) | null = null;
	readonly added: string[] = [];
	readonly removed: string[] = [];
	private readonly live = new Map<string, Array<(event: { data: string }) => void>>();

	constructor(url: string) {
		this.url = url;
		TrackingEventSource.last = this;
	}
	addEventListener(name: string, fn: (event: { data: string }) => void): void {
		this.added.push(name);
		const list = this.live.get(name) ?? [];
		list.push(fn);
		this.live.set(name, list);
	}
	removeEventListener(name: string, fn: (event: { data: string }) => void): void {
		this.removed.push(name);
		const list = this.live.get(name) ?? [];
		const at = list.indexOf(fn);
		if (at >= 0) list.splice(at, 1);
		if (list.length === 0) this.live.delete(name);
	}
	dispatch(name: string, data: unknown): void {
		for (const fn of this.live.get(name) ?? []) fn({ data: JSON.stringify(data) });
	}
	count(name: string): number {
		return (this.live.get(name) ?? []).length;
	}
}

interface PageApi {
	listen<T>(event: string, fn: (payload: T) => void): () => void;
	once<T>(event: string, timeoutMs?: number): Promise<T>;
}

function install(): { api: PageApi; source: TrackingEventSource } {
	TrackingEventSource.last = null;
	const scope: Record<string, any> = { EventSource: TrackingEventSource };
	const snippet = bootstrapSource({ baseUrl: "http://127.0.0.1:1", token: "t", port: 1 });
	const factory = new Function("window", "location", `return ${snippet};`) as (
		scope: Record<string, any>,
		location: { search: string },
	) => PageApi;
	return { api: factory(scope, { search: "" }), source: TrackingEventSource.last! };
}

describe("event unsubscribe", () => {
	test("the last unsubscribe detaches the stream listener and frees the name", () => {
		const { api, source } = install();
		const seen: number[] = [];
		const offA = api.listen<number>("tick", (n) => seen.push(n));
		const offB = api.listen<number>("tick", (n) => seen.push(n * 10));
		expect(source.count("tick")).toBe(1);

		offA();
		expect(source.count("tick")).toBe(1);
		expect(source.removed).toEqual([]);
		source.dispatch("tick", 2);
		expect(seen).toEqual([20]);

		offB();
		expect(source.count("tick")).toBe(0);
		expect(source.removed).toEqual(["tick"]);
		source.dispatch("tick", 3);
		expect(seen).toEqual([20]);

		// A fresh listener re-binds, proving the name left `asked`, not just the local set.
		api.listen<number>("tick", () => {});
		expect(source.count("tick")).toBe(1);
		expect(source.added.filter((name) => name === "tick")).toHaveLength(2);
	});

	test("a pending once keeps the stream listener until it settles", async () => {
		const { api, source } = install();
		const once = api.once<number>("tick", 100);
		const off = api.listen<number>("tick", () => {});
		off();
		expect(source.count("tick")).toBe(1);
		source.dispatch("tick", 7);
		expect(await once).toBe(7);
	});
});
