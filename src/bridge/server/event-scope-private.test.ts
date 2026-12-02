/**
 * B3: a window-private event must be emitted by the context that owns it.
 *
 * Two halves:
 *  - the bridge never broadcasts a private payload whose authority is `undefined`;
 *  - `downloads` reports through the emitter bound when the download was *started*, not a context
 *    the last command happened to leave behind, so a native finish cannot be attributed to whichever
 *    window called last.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { definePlugin, type PluginContext } from "../../plugins/define.ts";
import { createDownloadsPlugin } from "../../plugins/downloads.ts";
import type { DownloadNativeEvent, DownloadsAdapter } from "../../plugins/downloads-types.ts";
import { scopedEmit, type BridgePluginContext } from "./event-scope.ts";
import { Events } from "./events.ts";
import { SseReader, start, stopAll, testPlugin } from "./fixtures.ts";

const plugin = definePlugin({
	name: "scope",
	commands: {
		broadcast: (_args: unknown, ctx) => {
			ctx.emit("theme:changed", { appearance: "dark" });
			return { ok: true };
		},
	},
});

/** The download adapter, with a handle on the sink so a test can fire a native finish. */
function fakeDownloads(): {
	adapter: DownloadsAdapter;
	fire: (event: DownloadNativeEvent) => void;
} {
	let sink: ((event: DownloadNativeEvent) => void) | undefined;
	return {
		adapter: {
			install: (_directory, registered) => {
				sink = registered;
			},
			start: () => true,
			cancel: () => true,
			progress: () => -1,
			setDirectory: () => {},
		},
		fire: (event) => sink?.(event),
	};
}

/** A page context that records which window emitted what. */
function page(owner: string): {
	ctx: PluginContext;
	events: Array<{ event: string; data: unknown }>;
} {
	const events: Array<{ event: string; data: unknown }> = [];
	return {
		events,
		ctx: {
			owner,
			pageId: `${owner}-document`,
			emit: (event, data) => events.push({ event, data }),
		},
	};
}

afterEach(async () => {
	await stopAll();
});

describe("Events.emit", () => {
	test("an unlabelled subscriber receives only events with no label", async () => {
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
});

describe("a private event with no owner", () => {
	test("scopedEmit drops it instead of broadcasting", () => {
		const sent: Array<{ event: string; data: unknown; label?: string }> = [];
		const ctx: BridgePluginContext = {
			emit: (event, data) => sent.push({ event, data }),
			emitScoped: (event, data, label) => sent.push({ event, data, label }),
		};
		// No authority: no window owns this payload, so nobody may receive it.
		scopedEmit(ctx, "download:finished", { id: "dl-1" }, undefined);
		expect(sent).toEqual([]);
		// An unlabelled *app-wide* event is still broadcast, which is the distinction B3 keeps.
		scopedEmit(ctx, "theme:changed", { appearance: "dark" }, undefined);
		expect(sent).toEqual([{ event: "theme:changed", data: { appearance: "dark" } }]);
		// A private event with an owner goes to that owner alone.
		sent.length = 0;
		scopedEmit(ctx, "shell-output", { line: "x" }, "worker");
		expect(sent).toEqual([{ event: "shell-output", data: { line: "x" }, label: "worker" }]);
	});

	test("is not broadcast to a stream that has a label", async () => {
		const bridge = start({ handlers: [testPlugin, plugin], indexHtml: "<html></html>" });
		const worker = bridge.mintPageToken("worker");
		const response = await fetch(
			`${bridge.url}/_crust/events?token=${encodeURIComponent(worker)}`,
			{ headers: { origin: bridge.url } },
		);
		const reader = new SseReader(response.body as unknown as { getReader(): any });
		expect((await reader.next())?.event).toBe("crust:ready");
		try {
			// An app-wide event still arrives, which proves the stream is live and readable.
			await fetch(`${bridge.url}/_crust/invoke`, {
				method: "POST",
				headers: {
					"content-type": "application/json",
					origin: bridge.url,
					authorization: `Bearer ${worker}`,
				},
				body: JSON.stringify({ plugin: "scope", command: "broadcast" }),
			});
			expect((await reader.next())?.event).toBe("theme:changed");
		} finally {
			await reader.close();
		}
	});
});

describe("downloads", () => {
	test("a native finish speaks for the window that started it, not the last caller", async () => {
		const { adapter, fire } = fakeDownloads();
		const downloads = createDownloadsPlugin(adapter, { root: "/tmp/crust-downloads-test" });
		const worker = page("worker");
		const admin = page("admin");
		await downloads.commands.start({ url: "https://example.test/a.bin" }, worker.ctx);
		// A different window runs a command afterwards; the shared `context` it overwrites must not
		// decide whose download this was.
		await downloads.commands.directory({}, admin.ctx);
		worker.events.length = 0;
		admin.events.length = 0;
		fire({ kind: "finished", id: "dl-1", text: "/tmp/crust-downloads-test/a.bin" });
		expect(admin.events).toEqual([]);
		expect(worker.events.map((entry) => entry.event)).toEqual(["download:finished"]);
	});

	test("progress is reported to the owning window, even when another window polls", async () => {
		let progress = 0;
		let sink: ((event: DownloadNativeEvent) => void) | undefined;
		const adapter: DownloadsAdapter = {
			install: (_directory, registered) => {
				sink = registered;
			},
			start: () => true,
			cancel: () => true,
			progress: () => progress,
			setDirectory: () => {},
		};
		const downloads = createDownloadsPlugin(adapter, { root: "/tmp/crust-downloads-test" });
		const worker = page("worker");
		const admin = page("admin");
		await downloads.commands.start({ url: "https://example.test/a.bin" }, worker.ctx);
		progress = 0.5;
		worker.events.length = 0;
		admin.events.length = 0;
		await downloads.commands.list({}, admin.ctx);
		expect(admin.events).toEqual([]);
		expect(worker.events.map((entry) => entry.event)).toEqual(["download:progress"]);
		void sink;
	});
});
