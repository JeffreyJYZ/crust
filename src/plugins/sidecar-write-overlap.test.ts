/**
 * Writes to one child share a stdin stream and its single writer lock. Two overlapping `write`
 * calls used to let the second throw from getWriter() while the first still held the lock. Every
 * gate below is settled by the test, so ordering is proven without sleeps or timing budgets.
 */

import { describe, expect, test } from "bun:test";

import { makeControlCommands, type LiveSidecar } from "./sidecar-commands";
import type { SidecarChild } from "./sidecar-types";

const ctx = { emit: () => {} } as never;
const decoder = new TextDecoder();

interface Gate {
	promise: Promise<void>;
	open(): void;
	fail(error: unknown): void;
}

function gate(): Gate {
	let open!: () => void;
	let fail!: (error: unknown) => void;
	const promise = new Promise<void>((resolve, reject) => {
		open = () => resolve();
		fail = reject;
	});
	return { promise, open, fail };
}

const never = (): Promise<number> => new Promise<number>(() => {});

function child(stdin: WritableStream<Uint8Array>): SidecarChild {
	return {
		pid: 4242,
		stdin,
		stdout: null,
		stderr: null,
		exited: never(),
		exitCode: null,
		signalCode: null,
		kill() {},
	};
}

function liveFor(stdin: WritableStream<Uint8Array>, id: string): LiveSidecar {
	return { id, name: "tool", pid: 4242, startedAt: 0, child: child(stdin) };
}

function commandsFor(lives: LiveSidecar[]) {
	const running = new Map(lives.map((live) => [live.id, live]));
	const commands = makeControlCommands({ running, names: new Set(["tool"]), grace: 1000 });
	return { commands, running };
}

function gated() {
	const chunks: string[] = [];
	const entered = gate();
	const hold = gate();
	const stdin = new WritableStream<Uint8Array>({
		write(chunk) {
			chunks.push(decoder.decode(chunk));
			entered.open();
			return hold.promise;
		},
	});
	return { stdin, chunks, entered: entered.promise, hold };
}

/** A sink that settles each write at once, for the child that must not wait on another. */
function plain() {
	const chunks: string[] = [];
	const stdin = new WritableStream<Uint8Array>({
		write(chunk) {
			chunks.push(decoder.decode(chunk));
		},
	});
	return { stdin, chunks };
}

/** First getWriter() hands back a writer whose write settles only when the test fails it. */
function failOnce() {
	const chunks: string[] = [];
	const entered = gate();
	const failure = gate();
	const stream = new WritableStream<Uint8Array>({
		write(chunk) {
			chunks.push(decoder.decode(chunk));
		},
	});
	const realWriter = stream.getWriter.bind(stream);
	let first = true;
	const stdin = {
		getWriter() {
			if (!first) return realWriter();
			first = false;
			return {
				write() {
					entered.open();
					return failure.promise;
				},
				releaseLock() {},
			};
		},
	} as unknown as WritableStream<Uint8Array>;
	return { stdin, chunks, entered: entered.promise, failure };
}

describe("sidecar.write overlap", () => {
	test("writes to one child queue in call order and keep the stream usable", async () => {
		const sink = gated();
		const { commands } = commandsFor([liveFor(sink.stdin, "sidecar-1")]);
		const first = commands.write({ id: "sidecar-1", data: "AAA" }, ctx);
		await sink.entered;
		const second = commands.write({ id: "sidecar-1", data: "BBB" }, ctx);
		sink.hold.open();
		const [firstResult, secondResult] = await Promise.all([first, second]);
		expect(secondResult).toMatchObject({ ok: true, id: "sidecar-1", bytes: 3 });
		expect((secondResult as { code?: string }).code).toBeUndefined();
		expect(firstResult).toMatchObject({ ok: true, id: "sidecar-1", bytes: 3 });
		expect(sink.chunks).toEqual(["AAA", "BBB"]);
		expect(await commands.write({ id: "sidecar-1", data: "CCC" }, ctx)).toMatchObject({
			ok: true,
			bytes: 3,
		});
		expect(sink.chunks).toEqual(["AAA", "BBB", "CCC"]);
	});

	test("a failed write is mapped and does not poison the next write", async () => {
		const sink = failOnce();
		const { commands } = commandsFor([liveFor(sink.stdin, "sidecar-1")]);
		const first = commands.write({ id: "sidecar-1", data: "AAA" }, ctx);
		await sink.entered;
		const second = commands.write({ id: "sidecar-1", data: "BBB" }, ctx);
		sink.failure.fail(new Error("sink exploded"));
		const failed = await first;
		expect(failed).toMatchObject({ ok: false, code: "sidecar-write-failed" });
		expect((failed as { message: string }).message).toContain("sink exploded");
		const ok = await second;
		expect(ok).toMatchObject({ ok: true, id: "sidecar-1", bytes: 3 });
		expect(sink.chunks).toEqual(["BBB"]);
	});

	test("a pending write on one child never blocks another child", async () => {
		const a = gated();
		const b = plain();
		const { commands } = commandsFor([
			liveFor(a.stdin, "sidecar-1"),
			liveFor(b.stdin, "sidecar-2"),
		]);
		const first = commands.write({ id: "sidecar-1", data: "AAA" }, ctx);
		await a.entered;
		const other = await commands.write({ id: "sidecar-2", data: "BBB" }, ctx);
		expect(other).toMatchObject({ ok: true, id: "sidecar-2", bytes: 3 });
		expect(b.chunks).toEqual(["BBB"]);
		a.hold.open();
		expect(await first).toMatchObject({ ok: true });
	});

	test("a child registered later writes while an older child is pending", async () => {
		const a = gated();
		const b = plain();
		const { commands, running } = commandsFor([liveFor(a.stdin, "sidecar-1")]);
		const first = commands.write({ id: "sidecar-1", data: "AAA" }, ctx);
		await a.entered;
		running.set("sidecar-2", liveFor(b.stdin, "sidecar-2"));
		const result = await commands.write({ id: "sidecar-2", data: "BBB" }, ctx);
		expect(result).toMatchObject({ ok: true, id: "sidecar-2", bytes: 3 });
		expect(b.chunks).toEqual(["BBB"]);
		a.hold.open();
		await first;
	});

	test("an unknown id is refused without waiting behind a pending write", async () => {
		const a = gated();
		const { commands } = commandsFor([liveFor(a.stdin, "sidecar-1")]);
		const first = commands.write({ id: "sidecar-1", data: "AAA" }, ctx);
		await a.entered;
		try {
			const unknown = commands.write({ id: "missing", data: "x" }, ctx);
			let settled = false;
			void unknown.then(() => {
				settled = true;
			});
			await Promise.resolve();
			await Promise.resolve();
			expect(settled).toBe(true);
			expect(await unknown).toMatchObject({ ok: false, code: "sidecar-unknown-id" });
		} finally {
			a.hold.open();
			await first;
		}
	});
});
