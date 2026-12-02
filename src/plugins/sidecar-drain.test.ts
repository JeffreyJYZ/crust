/**
 * A daemon whose descendant keeps writing used to stream sidecar events forever: readers were never
 * cancelled. The post-exit ceiling stops both readers while keeping the lines already collected.
 */

import { describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createSidecarPlugin } from "./sidecar";
import type { SidecarChild, SidecarStdout } from "./sidecar-types";

const sleep = (ms: number): Promise<void> => Bun.sleep(ms);

function child(): {
	child: SidecarChild;
	push(text: string): void;
	finish(): void;
} {
	let out!: ReadableStreamDefaultController<Uint8Array>;
	let err!: ReadableStreamDefaultController<Uint8Array>;
	let settle!: (code: number) => void;
	const exited = new Promise<number>((resolve) => {
		settle = resolve;
	});
	const stream = (assign: (c: ReadableStreamDefaultController<Uint8Array>) => void) =>
		new ReadableStream<Uint8Array>({ start: assign });
	const bytes = new TextEncoder();
	return {
		child: {
			pid: 5150,
			stdin: new WritableStream<Uint8Array>(),
			stdout: stream((c) => void (out = c)),
			stderr: stream((c) => void (err = c)),
			exited,
			exitCode: null,
			signalCode: null,
			kill: () => {},
		},
		push: (text) => {
			try {
				out.enqueue(bytes.encode(text));
				err.enqueue(bytes.encode(text));
			} catch {
				// The reader was cancelled at the ceiling; that is the behaviour under test.
			}
		},
		finish: () => settle(0),
	};
}

describe("sidecar reader ceiling", () => {
	test("a continuous writer stops after the ceiling, with lines already kept", async () => {
		const root = await mkdtemp(join(tmpdir(), "crust-sidecar-drain-"));
		const events: SidecarStdout[] = [];
		const fake = child();
		try {
			await writeFile(join(root, "tool"), "", { mode: 0o644 });
			const plugin = createSidecarPlugin({
				dir: root,
				names: ["tool"],
				spawn: () => fake.child,
				drainQuietMs: 20,
				drainCeilingMs: 80,
			});
			const ctx = {
				emit: (event: string, data: unknown) => {
					if (event === "sidecar-stdout") events.push(data as SidecarStdout);
				},
			};
			const spawned = await plugin.commands.spawn({ name: "tool" }, ctx as never);
			if (!spawned.ok) throw new Error(spawned.message);
			fake.push("before\n");
			await sleep(5);
			fake.finish();
			const deadline = Date.now() + 300;
			while (Date.now() < deadline) {
				fake.push("tick\n");
				await sleep(10);
			}
			expect(events.length).toBeGreaterThan(0);
			expect(events.some((event) => event.stream === "stdout")).toBe(true);
			expect(events.some((event) => event.stream === "stderr")).toBe(true);
			const settled = events.length;
			await sleep(150);
			expect(events.length).toBe(settled);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	}, 10000);
});
