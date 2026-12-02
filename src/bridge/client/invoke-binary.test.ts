/**
 * Findings 9 and 25 on the real page client: a `Uint8Array` argument takes the bridge's binary
 * route, ordinary arguments keep the JSON body, and a BLOB nested inside a database-shaped result
 * is revived as bytes at any depth.
 */

import { afterEach, describe, expect, test } from "bun:test";

import { definePlugin } from "../../plugins/define";
import { bootstrapSource } from "../client.ts";
import { startBridge, type BridgeHandle } from "../server.ts";
import { PNG } from "../server/fixtures.ts";
import { installPage } from "./fixtures.ts";

const bytesPlugin = definePlugin({
	name: "bytes",
	commands: {
		echo: (args: unknown) => ({
			isBytes: args instanceof Uint8Array,
			length: args instanceof Uint8Array ? args.byteLength : 0,
			first: args instanceof Uint8Array ? Array.from(args.subarray(0, 4)) : [],
		}),
		nested: () => ({ ok: true, rows: [{ blob: PNG }], row: { blob: PNG } }),
	},
});

const running: BridgeHandle[] = [];

afterEach(async () => {
	while (running.length > 0) await running.pop()?.stop();
});

function start(): BridgeHandle {
	const bridge = startBridge({ handlers: [bytesPlugin] });
	running.push(bridge);
	return bridge;
}

describe("binary arguments from a page", () => {
	test("a Uint8Array argument reaches the handler as bytes, not numeric keys", async () => {
		const { api } = installPage(start());
		expect(await api.invoke("bytes", "echo", PNG)).toEqual({
			isBytes: true,
			length: PNG.byteLength,
			first: [0x89, 0x50, 0x4e, 0x47],
		});
	});

	test("every non-binary argument still goes through the JSON body", async () => {
		const { api } = installPage(start());
		expect(await api.invoke("bytes", "echo", { note: "plain" })).toEqual({
			isBytes: false,
			length: 0,
			first: [],
		});
	});

	test("a BLOB nested in rows and in one row survives the round trip", async () => {
		const { api } = installPage(start());
		const answer = (await api.invoke("bytes", "nested")) as {
			rows: Array<{ blob: Uint8Array }>;
			row: { blob: Uint8Array };
		};
		expect(answer.rows[0]!.blob).toBeInstanceOf(Uint8Array);
		expect(Array.from(answer.rows[0]!.blob)).toEqual(Array.from(PNG));
		expect(answer.row.blob).toBeInstanceOf(Uint8Array);
		expect(Array.from(answer.row.blob)).toEqual(Array.from(PNG));
	});

	test("the content-world relay receives a tagged binary envelope", async () => {
		let forwarded: unknown;
		const target: Record<string, any> = {
			crustInvoke: async (_plugin: string, _command: string, args: unknown) => {
				forwarded = args;
				return { ok: true, result: {} };
			},
		};
		const snippet = bootstrapSource({ baseUrl: "http://127.0.0.1:1", token: "t", port: 1 });
		const factory = new Function("window", "location", `return ${snippet};`) as (
			scope: Record<string, any>,
			location: { search: string },
		) => { invoke(name: string, command: string, args: unknown): Promise<unknown> };
		const api = factory(target, { search: "" });
		await api.invoke("clipboard", "writeImage", PNG);
		expect(typeof (forwarded as any).__crustInvokeBinary).toBe("string");
		expect((forwarded as any).__crustInvokeBinary).toBe(Buffer.from(PNG).toString("base64"));
	});
});
