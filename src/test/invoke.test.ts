/**
 * The invoke wire shape of `crust/test`'s transport: the request body the
 * bridge expects, and how a refusal answer becomes the plugin's own error.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { connectBridge, TestInvokeError } from "./connect.ts";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface RecordedCall {
	url: string;
	method?: string;
	headers?: Record<string, string>;
	body?: string;
}

function stubFetch(respond: () => Response) {
	const calls: RecordedCall[] = [];
	const fetchImpl = async (input: string, init?: RequestInit): Promise<Response> => {
		calls.push({
			url: input,
			method: init?.method,
			headers: init?.headers as Record<string, string> | undefined,
			body: typeof init?.body === "string" ? init.body : undefined,
		});
		return respond();
	};
	return { calls, fetchImpl };
}

const okResult = (result: unknown, status = 200): Response =>
	new Response(JSON.stringify({ ok: true, result }), { status });

async function connected(respond: () => Response) {
	const dir = mkdtempSync(join(tmpdir(), "crust-test-invoke-"));
	dirs.push(dir);
	const path = join(dir, "handshake.json");
	writeFileSync(
		path,
		JSON.stringify({
			url: "http://127.0.0.1:49152/",
			token: "main-token",
			tokens: { main: "main-token" },
		}),
	);
	const stub = stubFetch(respond);
	const connection = await connectBridge({
		env: { CRUST_TEST: "1", CRUST_DEV_FILE: path },
		fetch: stub.fetchImpl,
		sleep: async () => {},
		timeoutMs: 1000,
	});
	return { ...stub, connection };
}

describe("invoke wire shape", () => {
	test("invoke encodes plugin, command and args in the shape the bridge expects", async () => {
		const { calls, connection } = await connected(() => okResult({ ok: true, x: 1, y: 2 }));
		const before = calls.length;

		const answer = await connection.invoke("testing", "scroll", { to: "bottom" });
		expect(answer).toEqual({ ok: true, x: 1, y: 2 });

		const call = calls[before];
		expect(call?.url).toBe("http://127.0.0.1:49152/_crust/invoke");
		expect(call?.method).toBe("POST");
		expect(call?.headers).toEqual({
			origin: "http://127.0.0.1:49152",
			authorization: "Bearer main-token",
			"content-type": "application/json",
		});
		expect(call?.body === undefined ? undefined : JSON.parse(call.body)).toEqual({
			plugin: "testing",
			command: "scroll",
			args: { to: "bottom" },
			window: "main",
		});
	});

	test("a bridge answer with ok: false raises the plugin's own message", async () => {
		let mode: "typed" | "envelope" = "typed";
		const { connection } = await connected(() =>
			mode === "typed"
				? okResult(
						{
							ok: false,
							code: "not-found",
							message: 'crust: no element matching "#missing"',
						},
						404,
					)
				: new Response(
						JSON.stringify({
							ok: false,
							error: {
								code: "forbidden",
								message: "testing:query is not granted to main",
							},
						}),
						{ status: 403 },
					),
		);

		await expect(
			connection.invoke("testing", "query", { selector: "#missing" }),
		).rejects.toMatchObject({
			code: "not-found",
			message: 'crust: no element matching "#missing"',
		});
		await expect(
			connection.invoke("testing", "query", { selector: "#missing" }),
		).rejects.toBeInstanceOf(TestInvokeError);

		mode = "envelope";
		await expect(
			connection.invoke("testing", "query", { selector: "#missing" }),
		).rejects.toMatchObject({
			code: "forbidden",
			message: "testing:query is not granted to main",
			status: 403,
		});
	});
});
