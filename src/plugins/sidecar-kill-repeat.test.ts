/**
 * A repeated `sidecar.kill` must not leave the earlier grace timer orphaned. The handler replaces
 * `live.killTimer` on every kill, so without a clear the first handle survives with no owner: its
 * escalation still runs and the registry can be signalled twice. The stubs below never settle
 * `exited` and never set `signalCode`, so both grace callbacks stay reachable and deterministic.
 */

import { describe, expect, test } from "bun:test";

import { makeControlCommands, type LiveSidecar } from "./sidecar-commands";
import type { SidecarChild } from "./sidecar-types";

type Handle = ReturnType<typeof setTimeout>;

const ctx = { emit: () => {} } as never;

function stub(): { child: SidecarChild; signals: string[] } {
	const signals: string[] = [];
	const child: SidecarChild = {
		pid: 4242,
		stdin: null,
		stdout: null,
		stderr: null,
		exited: new Promise<number>(() => {}),
		exitCode: null,
		signalCode: null,
		kill(signal) {
			signals.push(String(signal ?? "SIGTERM"));
		},
	};
	return { child, signals };
}

function liveFor(child: SidecarChild): LiveSidecar {
	return {
		id: "sidecar-1",
		name: "tool",
		pid: child.pid,
		startedAt: Date.now(),
		child,
	};
}

function commandsFor(live: LiveSidecar, grace: number) {
	const running = new Map<string, LiveSidecar>([[live.id, live]]);
	const commands = makeControlCommands({ running, names: new Set(["tool"]), grace });
	return { running, commands };
}

function markDeparted(child: SidecarChild): void {
	Object.defineProperty(child, "signalCode", { value: "SIGKILL", configurable: true });
}

describe("sidecar.kill on a repeated call", () => {
	test("two kills leave no orphaned grace timer", async () => {
		const { child } = stub();
		const live = liveFor(child);
		const { commands } = commandsFor(live, 1000);

		const globals = globalThis as unknown as {
			setTimeout: typeof setTimeout;
			clearTimeout: typeof clearTimeout;
		};
		const nativeSet = globals.setTimeout;
		const nativeClear = globals.clearTimeout;
		const scheduled: Handle[] = [];
		const cleared: Handle[] = [];
		globals.setTimeout = ((fn: () => void, ms?: number) => {
			const handle = nativeSet(fn, ms);
			scheduled.push(handle);
			return handle;
		}) as typeof setTimeout;
		globals.clearTimeout = ((handle: Handle) => {
			cleared.push(handle);
			nativeClear(handle);
		}) as typeof clearTimeout;

		try {
			expect(await commands.kill({ id: live.id }, ctx)).toMatchObject({
				ok: true,
				killed: true,
			});
			expect(await commands.kill({ id: live.id }, ctx)).toMatchObject({
				ok: true,
				killed: true,
			});
			expect(scheduled.length).toBe(2);
			const orphan = scheduled.filter(
				(handle) => handle !== live.killTimer && !cleared.includes(handle),
			);
			expect(cleared.length).toBe(1);
			expect(orphan).toEqual([]);
		} finally {
			globals.setTimeout = nativeSet;
			globals.clearTimeout = nativeClear;
			for (const handle of scheduled) nativeClear(handle);
		}
	});

	test("two kills escalate once, not twice", async () => {
		const { child, signals } = stub();
		const live = liveFor(child);
		const { running, commands } = commandsFor(live, 10);

		await commands.kill({ id: live.id }, ctx);
		await commands.kill({ id: live.id }, ctx);
		await Bun.sleep(60);

		expect(signals.filter((signal) => signal === "SIGTERM")).toHaveLength(2);
		expect(signals.filter((signal) => signal === "SIGKILL")).toHaveLength(1);

		markDeparted(child);
		await Bun.sleep(40);
		expect(running.has(live.id)).toBe(false);
	});
});
