/**
 * The CI race: a process group can vanish from `kill(-pgid, 0)` while the direct child is still
 * being reaped. These pin that `terminatePty` answers clean only after both facts are true, and
 * otherwise waits or answers incomplete. Fake timers, no real child, no orphans.
 */
import { describe, expect, jest, test } from "bun:test";
import { terminatePty } from "./pty-kill";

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

describe("group gone before the child is reaped", () => {
	test("the close stays pending until the direct child exits", async () => {
		jest.useFakeTimers();
		try {
			const child = fakeChild();
			const pending = terminatePty(
				child,
				() => {},
				() => false,
				100,
			);
			let settled = false;
			void pending.then(() => {
				settled = true;
			});
			await Promise.resolve();
			await Promise.resolve();
			// Group ESRCH alone is not enough: the pid may still be in the process table.
			expect(settled).toBe(false);
			child.finish(0, "SIGKILL");
			await Promise.resolve();
			await Promise.resolve();
			expect(await pending).toBe("clean");
		} finally {
			jest.useRealTimers();
		}
	});

	test("a child that never settles is incomplete, never a clean close", async () => {
		jest.useFakeTimers();
		try {
			const child = fakeChild();
			const pending = terminatePty(
				child,
				() => {},
				() => false,
				100,
			);
			jest.advanceTimersByTime(400);
			expect(await pending).toBe("incomplete");
		} finally {
			jest.useRealTimers();
		}
	});
});
