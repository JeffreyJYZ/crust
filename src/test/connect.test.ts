/**
 * The connect half of `crust/test`: the gate, the handshake, per-label
 * tokens and the readiness poll, against a stub fetch and a hand-written
 * handshake file. The invoke wire shape lives in `invoke.test.ts`.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { type ConnectOptions, connectBridge, NotATestRunError } from "./connect.ts";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function handshakeFile(body: Record<string, unknown>): string {
	const dir = mkdtempSync(join(tmpdir(), "crust-test-connect-"));
	dirs.push(dir);
	const path = join(dir, "handshake.json");
	writeFileSync(path, JSON.stringify(body));
	return path;
}

interface RecordedCall {
	url: string;
	headers?: Record<string, string>;
}

function stubFetch(respond: (attempt: number) => Response | Error) {
	const calls: RecordedCall[] = [];
	const fetchImpl = async (input: string, init?: RequestInit): Promise<Response> => {
		calls.push({ url: input, headers: init?.headers as Record<string, string> | undefined });
		const answer = respond(calls.length);
		if (answer instanceof Error) throw answer;
		return answer;
	};
	return { calls, fetchImpl };
}

const okResult = (result: unknown): Response =>
	new Response(JSON.stringify({ ok: true, result }), { status: 200 });

function optionsFor(path: string, extra: Partial<ConnectOptions> = {}): ConnectOptions {
	return {
		env: { CRUST_TEST: "1", CRUST_DEV_FILE: path },
		sleep: async () => {},
		timeoutMs: 1000,
		...extra,
	};
}

const twoLabels = {
	url: "http://127.0.0.1:49152",
	token: "main-token",
	tokens: { main: "main-token", prefs: "prefs-token" },
};

describe("connectBridge", () => {
	test("a missing handshake throws the named not-a-test-run error", async () => {
		const { calls, fetchImpl } = stubFetch(() => okResult({}));
		const missing = join(tmpdir(), "crust-test-no-such-handshake.json");
		const attempt = () =>
			connectBridge(optionsFor(missing, { fetch: fetchImpl, timeoutMs: 0 }));
		await expect(attempt()).rejects.toBeInstanceOf(NotATestRunError);
		await expect(attempt()).rejects.toMatchObject({
			code: "not-a-test-run",
			message: expect.stringContaining("was not started by the test command"),
		});
		expect(calls).toHaveLength(0);
	});

	test("a token is read for the requested label and not for another", async () => {
		const path = handshakeFile(twoLabels);
		const { fetchImpl } = stubFetch(() => okResult({ ok: true, hooked: true, entries: [] }));
		const main = await connectBridge(optionsFor(path, { fetch: fetchImpl }));
		expect(main.label).toBe("main");
		expect(main.page("prefs").label).toBe("prefs");

		// A label with no token in the handshake is refused, never served
		// another window's token.
		expect(() => main.page("ghost")).toThrow(NotATestRunError);
		expect(() => main.page("ghost")).toThrow(
			expect.objectContaining({ code: "not-a-test-run" }),
		);

		const direct = await connectBridge(optionsFor(path, { fetch: fetchImpl, label: "prefs" }));
		expect(direct.label).toBe("prefs");
	});

	test("the token for the label rides on the request, per label", async () => {
		const path = handshakeFile(twoLabels);
		const { calls, fetchImpl } = stubFetch(() => okResult({ ok: true }));
		const main = await connectBridge(optionsFor(path, { fetch: fetchImpl }));
		await main.page("prefs").invoke("testing", "query", { selector: "#x" });
		expect(calls[calls.length - 1]?.headers?.authorization).toBe("Bearer prefs-token");
	});

	test("production (no CRUST_TEST) never reaches the network", async () => {
		const path = handshakeFile(twoLabels);
		const { calls, fetchImpl } = stubFetch(() => okResult({}));
		await expect(
			connectBridge({
				env: { CRUST_DEV_FILE: path },
				fetch: fetchImpl,
				sleep: async () => {},
				timeoutMs: 1000,
			}),
		).rejects.toBeInstanceOf(NotATestRunError);
		expect(calls).toHaveLength(0);
	});

	test("connect polls through transport failures until the bridge answers", async () => {
		const path = handshakeFile(twoLabels);
		const sleeps: number[] = [];
		const { calls, fetchImpl } = stubFetch((attempt) =>
			attempt < 3 ? new Error("connect ECONNREFUSED") : okResult({ ok: true }),
		);
		const connection = await connectBridge(
			optionsFor(path, {
				fetch: fetchImpl,
				sleep: async (ms) => {
					sleeps.push(ms);
				},
			}),
		);
		expect(connection.label).toBe("main");
		expect(calls.length).toBeGreaterThanOrEqual(3);
		expect(sleeps.length).toBeGreaterThanOrEqual(1);
	});

	test("close drops the connection and later invokes refuse by name", async () => {
		const path = handshakeFile(twoLabels);
		const { fetchImpl } = stubFetch(() => okResult({ ok: true }));
		const connection = await connectBridge(optionsFor(path, { fetch: fetchImpl }));
		connection.close();
		expect(connection.closed).toBe(true);
		await expect(connection.invoke("testing", "query", {})).rejects.toMatchObject({
			code: "closed",
		});
	});
});
