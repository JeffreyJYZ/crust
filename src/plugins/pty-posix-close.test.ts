/**
 * The POSIX close contract, proved with fake timers and an injected child: SIGTERM first, SIGKILL
 * only if the process group is still live, a bounded `incomplete` answer when it never leaves, and
 * a page close that stays pending until the backend confirms termination.
 */
import { describe, expect, jest, test } from "bun:test";
import { createPtyPlugin } from "@/plugins/pty";
import type { PtyBackend, PtyCleanup, PtyTerminal } from "./pty-backend";
import { fakePty, ptyEvents } from "./pty-fake";
import { terminatePty } from "./pty-kill";
import { retryableClose } from "./pty-posix";
import type { GroupChild } from "./shell-group";

function fakeChild() {
	let resolveExit: (code: number) => void = () => {};
	const exited = new Promise<number>((resolve) => {
		resolveExit = resolve;
	});
	const child = {
		pid: 4242,
		exitCode: null as number | null,
		signalCode: null as string | number | null,
		exited,
		kill: () => {},
		finish(code: number, signal: string): void {
			child.exitCode = code;
			child.signalCode = signal;
			resolveExit(code);
		},
	};
	return child;
}

describe("POSIX termination escalation", () => {
	test("a stubborn group gets SIGTERM then SIGKILL, and resolves clean when it leaves", async () => {
		jest.useFakeTimers();
		try {
			const child = fakeChild();
			const signals: string[] = [];
			let live = true;
			const signal = (_child: GroupChild, name: string): void => {
				signals.push(name);
				if (name === "SIGKILL") {
					live = false;
					child.finish(0, name);
				}
			};
			const pending = terminatePty(child, signal, () => live, 100);
			expect(signals).toEqual(["SIGTERM"]);
			jest.advanceTimersByTime(100);
			expect(signals).toEqual(["SIGTERM", "SIGKILL"]);
			jest.advanceTimersByTime(20);
			expect(await pending).toBe("clean");
		} finally {
			jest.useRealTimers();
		}
	});

	test("a group that accepted SIGTERM is never sent SIGKILL", async () => {
		jest.useFakeTimers();
		try {
			const child = fakeChild();
			const signals: string[] = [];
			let live = true;
			const signal = (_child: GroupChild, name: string): void => {
				signals.push(name);
				if (name === "SIGTERM") {
					live = false;
					child.finish(0, name);
				}
			};
			const pending = terminatePty(child, signal, () => live, 100);
			jest.advanceTimersByTime(100);
			expect(signals).toEqual(["SIGTERM"]);
			expect(await pending).toBe("clean");
		} finally {
			jest.useRealTimers();
		}
	});

	test("a finished direct child does not hide descendants still in the group", async () => {
		jest.useFakeTimers();
		try {
			const child = fakeChild();
			child.exitCode = 3;
			const signals: string[] = [];
			let live = true;
			const signal = (_child: GroupChild, name: string): void => {
				signals.push(name);
				if (name === "SIGKILL") {
					live = false;
					child.finish(0, name);
				}
			};
			const pending = terminatePty(child, signal, () => live, 100);
			jest.advanceTimersByTime(120);
			expect(signals).toEqual(["SIGTERM", "SIGKILL"]);
			expect(await pending).toBe("clean");
		} finally {
			jest.useRealTimers();
		}
	});

	test("a group that never leaves answers incomplete at the deadline", async () => {
		jest.useFakeTimers();
		try {
			const child = fakeChild();
			const signals: string[] = [];
			const signal = (_child: GroupChild, name: string): void => void signals.push(name);
			const pending = terminatePty(child, signal, () => true, 100);
			jest.advanceTimersByTime(400);
			expect(signals).toEqual(["SIGTERM", "SIGKILL"]);
			expect(await pending).toBe("incomplete");
		} finally {
			jest.useRealTimers();
		}
	});
});

describe("the close a page sees", () => {
	test("an unreleased native handle is a typed cleanup failure, never closed:true", async () => {
		const pty = fakePty();
		pty.setCleanup("incomplete");
		const sink = ptyEvents();
		const plugin = createPtyPlugin({}, "darwin", pty.backend);
		const opened = plugin.commands.open({ cols: 80, rows: 24 }, sink.ctx);
		const id = (opened as { id: string }).id;
		expect(await plugin.commands.close({ id })).toMatchObject({
			ok: false,
			code: "terminal-cleanup-incomplete",
		});
		// The handle is closed, but a retry is never told `closed: true` for a held native slot.
		expect(await plugin.commands.close({ id })).toMatchObject({ ok: true, closed: false });
		pty.finish(0);
		await Promise.resolve();
		await Promise.resolve();
		expect(sink.events.find((entry) => entry.event === "pty-exit")?.data).toMatchObject({
			signal: "SIGTERM",
		});
	});

	test("close stays pending until the backend confirms the child is gone", async () => {
		let release: (result: PtyCleanup) => void = () => {};
		const gate = new Promise<PtyCleanup>((resolve) => {
			release = resolve;
		});
		const terminal: PtyTerminal = {
			pid: 1,
			closed: false,
			cleanup: "clean",
			exitCode: null,
			signalCode: null,
			exited: gate.then(() => 9),
			write: () => 0,
			resize: () => {},
			close: () => gate,
			kill: () => {},
		};
		const backend: PtyBackend = { open: () => terminal };
		const plugin = createPtyPlugin({}, "darwin", backend);
		const opened = plugin.commands.open({ cols: 80, rows: 24 }, { emit: () => {} });
		const id = (opened as { id: string }).id;
		const closing = plugin.commands.close({ id });
		let settled = false;
		void closing.then(() => {
			settled = true;
		});
		await Bun.sleep(0);
		expect(settled).toBe(false);
		release("clean");
		expect(await closing).toMatchObject({ ok: true, closed: true, id });
	});
});

describe("retry after an incomplete POSIX close", () => {
	test("an incomplete attempt is retried, while a clean close is memoised", async () => {
		let attempts = 0;
		const close = retryableClose(async () => {
			attempts++;
			return attempts === 1 ? "incomplete" : "clean";
		});
		expect(await close()).toBe("incomplete");
		expect(await close()).toBe("clean");
		expect(await close()).toBe("clean");
		expect(attempts).toBe(2);
	});

	test("a rejected attempt is retried and concurrent calls share one attempt", async () => {
		let attempts = 0;
		const close = retryableClose(async () => {
			attempts++;
			if (attempts === 1) throw new Error("signal refused");
			return "clean";
		});
		await expect(close()).rejects.toThrow("signal refused");
		const results = await Promise.all([close(), close()]);
		expect(results).toEqual(["clean", "clean"]);
		expect(attempts).toBe(2);
	});
});
