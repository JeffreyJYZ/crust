/**
 * The fullscreen restore rule: a fullscreen app owns its own Space, so it is only brought back when
 * the probe actually activated. These are replay tests: the runner is injected, so no app is
 * activated and the real frontmost app is never read.
 */
import { expect, test } from "bun:test";
import { makeFocus, type CommandResult, type Runner } from "./focus.ts";

interface Call {
	command: string[];
	timeoutMs: number;
}

/** A runner that records each call and replays queued results. */
function recorder(...results: CommandResult[]): { runner: Runner; calls: Call[] } {
	const calls: Call[] = [];
	const runner: Runner = async (command, timeoutMs) => {
		calls.push({ command, timeoutMs });
		const next = results.shift();
		if (next === undefined) throw new Error("no queued result");
		return next;
	};
	return { runner, calls };
}

const ok = (stdout: string): CommandResult => ({ code: 0, stdout });

test("a fullscreen capture is restored when the probe activated", async () => {
	const { runner, calls } = recorder(ok(""));
	const { restoreFocus } = makeFocus(runner, "darwin");
	await restoreFocus({ name: "Ghostty", fullscreen: true }, { activated: true });
	expect(calls).toHaveLength(1);
	expect(calls[0]!.command).toEqual(["open", "-a", "Ghostty"]);
});

test("a fullscreen capture is left alone when the probe never activated", async () => {
	const { runner, calls } = recorder();
	const { restoreFocus } = makeFocus(runner, "darwin");
	await restoreFocus({ name: "Ghostty", fullscreen: true }, { activated: false });
	expect(calls).toHaveLength(0);
});

test("verified restore brings a fullscreen capture back after activation", async () => {
	const { runner, calls } = recorder(ok(""), ok("Ghostty"), ok("false"));
	const { restoreFocusVerified } = makeFocus(runner, "darwin");
	const result = await restoreFocusVerified(
		{ name: "Ghostty", fullscreen: true },
		{ activated: true, attempts: 2, delayMs: 0, sleep: async () => {} },
	);
	expect(result).toEqual({ restored: true, actual: "Ghostty" });
	expect(calls[0]!.command).toEqual(["open", "-a", "Ghostty"]);
});

test("verified restore skips a fullscreen capture when the probe never activated", async () => {
	const { runner, calls } = recorder();
	const { restoreFocusVerified } = makeFocus(runner, "darwin");
	const result = await restoreFocusVerified(
		{ name: "Ghostty", fullscreen: true },
		{ activated: false },
	);
	expect(result).toEqual({ restored: false });
	expect(calls).toHaveLength(0);
});

test("verified restore does nothing when nothing was captured", async () => {
	const { runner, calls } = recorder();
	const { restoreFocusVerified } = makeFocus(runner, "darwin");
	const result = await restoreFocusVerified(undefined);
	expect(result).toEqual({ restored: false });
	expect(calls).toHaveLength(0);
});
