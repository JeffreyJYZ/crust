/**
 * Finding 14: a window-private payload emitted by one page must not reach a stream opened with
 * another window's token. App-wide events stay broadcast, including to unlabelled streams.
 */
import { afterEach, expect, test } from "bun:test";
import { definePlugin } from "../../plugins/define.ts";
import { Events } from "./events.ts";
import { SseReader, headers, start, stopAll, testPlugin } from "./fixtures.ts";

const plugin = definePlugin({
	name: "scope",
	commands: {
		private: (_args: unknown, ctx) => {
			ctx.emit("shell-output", { id: "shell-1", stream: "stdout", line: "secret" });
			return { ok: true };
		},
		app: (_args: unknown, ctx) => {
			ctx.emit("theme:changed", { appearance: "dark" });
			return { ok: true };
		},
	},
});

async function stream(bridge: ReturnType<typeof start>, token: string): Promise<SseReader> {
	const response = await fetch(`${bridge.url}/_crust/events?token=${encodeURIComponent(token)}`, {
		headers: { origin: bridge.url },
	});
	if (response.status !== 200) throw new Error(`stream refused with ${response.status}`);
	const reader = new SseReader(response.body as unknown as { getReader(): any });
	expect((await reader.next())?.event).toBe("crust:ready");
	return reader;
}

async function invoke(bridge: ReturnType<typeof start>, token: string, command: string) {
	return await fetch(`${bridge.url}/_crust/invoke`, {
		method: "POST",
		headers: headers(bridge, { authorization: `Bearer ${token}` }),
		body: JSON.stringify({ plugin: "scope", command }),
	});
}

afterEach(async () => {
	await stopAll();
});

test("shell output reaches only the stream with the emitting window's label", async () => {
	const bridge = start({ handlers: [testPlugin, plugin], indexHtml: "<html></html>" });
	const worker = bridge.mintPageToken("worker");
	const admin = bridge.mintPageToken("admin");
	const workerStream = await stream(bridge, worker);
	const adminStream = await stream(bridge, admin);
	try {
		expect((await invoke(bridge, worker, "private")).status).toBe(200);
		expect((await invoke(bridge, worker, "app")).status).toBe(200);
		expect((await workerStream.next())?.event).toBe("shell-output");
		expect((await adminStream.next())?.event).toBe("theme:changed");
	} finally {
		await workerStream.close();
		await adminStream.close();
	}
});

test("an unlabelled subscriber keeps receiving unscoped events only", async () => {
	const events = new Events(undefined);
	const labelled = events.stream(1, undefined, "worker");
	const plain = events.stream(1);
	const reader = (response: Response): SseReader =>
		new SseReader(response.body as unknown as { getReader(): any });
	const a = reader(labelled);
	const b = reader(plain);
	expect((await a.next())?.event).toBe("crust:ready");
	expect((await b.next())?.event).toBe("crust:ready");
	events.emit("shell-output", { line: "private" }, "worker");
	expect((await a.next())?.event).toBe("shell-output");
	events.emit("theme:changed", { appearance: "dark" });
	expect((await a.next())?.event).toBe("theme:changed");
	expect((await b.next())?.event).toBe("theme:changed");
	await a.close();
	await b.close();
	events.stop();
});
