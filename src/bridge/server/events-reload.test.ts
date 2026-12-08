/**
 * The dev signal file as a bridge event: one frame per token change, and nothing
 * when the token is empty or unchanged (a failed rebuild writes no token).
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { publishReload } from "@/cli/dev/reload.ts";
import { DEV_RELOAD_EVENT, Events, RELOAD_ENV } from "./events.ts";
import { SseReader } from "./fixtures.ts";

afterEach(() => {
	delete process.env[RELOAD_ENV];
});

type Frame = { event: string; data: string };

/**
 * One in-flight read, reused across bounded waits. A wait that gives up must not abandon its
 * read: the abandoned promise still sits in the stream's queue and swallows the next frame.
 */
class Frames {
	private pending: Promise<Frame | null> | undefined;
	constructor(private readonly reader: SseReader) {}

	/** A frame, null for a closed stream, undefined when the wait expired with the read kept. */
	async within(ms: number): Promise<Frame | null | undefined> {
		this.pending ??= this.reader.next();
		const frame = await Promise.race([this.pending, Bun.sleep(ms).then(() => undefined)]);
		if (frame !== undefined) this.pending = undefined;
		return frame;
	}

	/**
	 * The wait is generous on purpose: this asserts a frame arrives, and under a full-suite run the
	 * event loop is shared with every other test, including a child process that boots AppKit, so a
	 * tight bound measures the machine's load rather than the watcher. A real failure still fails;
	 * it just takes longer to say so.
	 */
	async next(ms = 15_000): Promise<Frame | null> {
		return (await this.within(ms)) ?? null;
	}

	close() {
		return this.reader.close();
	}
}

/**
 * Prove the watch is live before anything is measured. `fs.watch` arms asynchronously, so a write
 * issued right after `watch()` can be lost: 9 of 300 writes were missed under concurrent load, and
 * an independent raw watcher on the same directory missed the same ones, which puts the miss in
 * the kernel notification and not in the bridge. Rewriting the token through the dev command's own
 * `publishReload` retries the driver; the bridge debounces and reads the final token, so a burst of
 * writes is still one frame.
 */
async function drive(
	frames: Frames,
	file: string,
	from: number,
	ms = 15_000,
): Promise<Frame | null> {
	const deadline = Date.now() + ms;
	for (let token = from; Date.now() < deadline; token++) {
		await publishReload(file, String(token));
		const frame = await frames.within(150);
		if (frame !== undefined) return frame;
	}
	return null;
}

function scratch(): { dir: string; file: string } {
	const dir = mkdtempSync(join(tmpdir(), "crust-reload-"));
	return { dir, file: join(dir, "dev-reload") };
}

describe("dev reload signal", () => {
	test("a changed token emits exactly one dev:reload frame", async () => {
		const { dir, file } = scratch();
		try {
			expect(await publishReload(file, "0")).toBe(true);
			process.env[RELOAD_ENV] = file;
			const events = new Events();
			const frames = new Frames(
				new SseReader(events.stream(1).body as ReadableStream<Uint8Array>),
			);
			expect((await frames.next())?.event).toBe("crust:ready");

			// Arm the watch first (see `drive`), then drain whatever the retry burst left behind.
			expect((await drive(frames, file, 1))?.event).toBe(DEV_RELOAD_EVENT);
			while (await frames.next(250)) {}

			// One change, exactly one frame: a second one means the same write emitted twice.
			expect(await publishReload(file, "final")).toBe(true);
			const frame = await frames.next();
			expect(frame?.event).toBe(DEV_RELOAD_EVENT);
			expect(typeof JSON.parse(frame?.data ?? "null").at).toBe("number");
			expect(await frames.next(300)).toBeNull();

			events.stop();
			await frames.close();
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	}, 30_000);

	test("a missing parent directory disables reload instead of throwing ENOENT", () => {
		const dir = mkdtempSync(join(tmpdir(), "crust-reload-"));
		try {
			const file = join(dir, "deleted", "dev-reload");
			const events = new Events(file);
			expect(events.retainedCleanups).toBe(0);
			expect(() => events.stop()).not.toThrow();
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("an empty token never emits", async () => {
		const { dir, file } = scratch();
		try {
			writeFileSync(file, "0");
			process.env[RELOAD_ENV] = file;
			const events = new Events();
			const frames = new Frames(
				new SseReader(events.stream(1).body as ReadableStream<Uint8Array>),
			);
			expect((await frames.next())?.event).toBe("crust:ready");

			// An empty token must never reach a page, so this waits a short bounded time and expects
			// nothing, the opposite assertion to the one above, and it must not wait the full budget
			// for a frame that correctly never comes.
			writeFileSync(file, "");
			expect(await frames.next(600)).toBeNull();

			events.stop();
			await frames.close();
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	}, 30_000);
});
