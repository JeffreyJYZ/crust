/**
 * Focus capture and restore are a courtesy around a GUI probe, so the only unit-testable edge is
 * the logic itself. `makeFocus` takes the command runner as a parameter: these tests never touch
 * the real frontmost app and never activate one, they replay results from an injected runner.
 */
import { readdir } from "node:fs/promises";
import { expect, test } from "bun:test";
import { EXEMPT, harnessImports, LAUNCHERS } from "./focus-callers.ts";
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

test("capture reads the frontmost app from a timeboxed osascript", async () => {
	const { runner, calls } = recorder(ok("  Brave\n"), ok("false"));
	const { captureFrontmost } = makeFocus(runner, "darwin");
	expect(await captureFrontmost()).toEqual({ name: "Brave", fullscreen: false });
	expect(calls).toHaveLength(2);
	expect(calls[0]!.command[0]).toBe("osascript");
	expect(calls[0]!.command[1]).toBe("-e");
	expect(calls[0]!.command[2]).toContain("frontmost is true");
	expect(calls[0]!.timeoutMs).toBeGreaterThan(0);
});

test("capture returns undefined when osascript fails or prints nothing", async () => {
	const failed = makeFocus(recorder({ code: 1, stdout: "Brave" }).runner, "darwin");
	expect(await failed.captureFrontmost()).toBeUndefined();
	const blank = makeFocus(recorder(ok("   \n")).runner, "darwin");
	expect(await blank.captureFrontmost()).toBeUndefined();
});

test("capture swallows a runner failure", async () => {
	const runner: Runner = async () => {
		throw new Error("osascript wedged");
	};
	const { captureFrontmost } = makeFocus(runner, "darwin");
	expect(await captureFrontmost()).toBeUndefined();
});

test("capture is a no-op off macOS", async () => {
	const { runner, calls } = recorder(ok("Brave"));
	const { captureFrontmost } = makeFocus(runner, "linux");
	expect(await captureFrontmost()).toBeUndefined();
	expect(calls).toHaveLength(0);
});

test("restore activates the captured app", async () => {
	const { runner, calls } = recorder(ok(""));
	const { restoreFocus } = makeFocus(runner, "darwin");
	await restoreFocus("Brave");
	expect(calls).toHaveLength(1);
	expect(calls[0]!.command).toEqual(["open", "-a", "Brave"]);
	expect(calls[0]!.timeoutMs).toBeGreaterThan(0);
});

test("restore falls back to Ghostty when nothing was captured", async () => {
	const { runner, calls } = recorder(ok(""));
	const { restoreFocus } = makeFocus(runner, "darwin");
	await restoreFocus();
	expect(calls[0]!.command).toEqual(["open", "-a", "Ghostty"]);
});

test("restore swallows a runner failure rather than failing a run", async () => {
	const runner: Runner = async () => {
		throw new Error("open missing");
	};
	const { restoreFocus } = makeFocus(runner, "darwin");
	await expect(restoreFocus("Brave")).resolves.toBeUndefined();
});

test("restore is a no-op off macOS", async () => {
	const { runner, calls } = recorder(ok(""));
	const { restoreFocus } = makeFocus(runner, "linux");
	await restoreFocus("Brave");
	expect(calls).toHaveLength(0);
});

/** A sleep that records instead of waiting, so a polling test costs the suite no time. */
function napper(): { slept: number[]; sleep: (ms: number) => Promise<void> } {
	const slept: number[] = [];
	return { slept, sleep: async (ms) => void slept.push(ms) };
}

/**
 * The verified restore exists because `open -a` returns before activation settles: "we called
 * restore" and "the app is frontmost again" are different claims, and only the second one is the
 * courtesy the human gets. Each read is replayed here, so the polling is tested without touching the
 * real frontmost app.
 */
test("verified restore polls until the captured app is frontmost again", async () => {
	const { runner, calls } = recorder(ok(""), ok("bun"), ok("false"), ok("WeChat"), ok("false"), ok("ghostty"), ok("false"));
	const { slept, sleep } = napper();
	const { restoreFocusVerified } = makeFocus(runner, "darwin");
	expect(await restoreFocusVerified("ghostty", { sleep })).toEqual({
		restored: true,
		actual: "ghostty",
	});
	// One `open -a`, then three reads; a sleep sits between reads only, never after the match.
	expect(calls).toHaveLength(7);
	expect(calls[0]!.command).toEqual(["open", "-a", "ghostty"]);
	expect(slept).toHaveLength(2);
});

test("verified restore reports the app it saw last when the target never comes back", async () => {
	const { runner, calls } = recorder(ok(""), ok("bun"), ok("false"), ok("WeChat"), ok("false"), ok("WeChat"), ok("false"));
	const { slept, sleep } = napper();
	const { restoreFocusVerified } = makeFocus(runner, "darwin");
	// A miss is not a pass: the run says which app is in front instead of claiming the restore.
	expect(await restoreFocusVerified("ghostty", { attempts: 3, delayMs: 5, sleep })).toEqual({
		restored: false,
		actual: "WeChat",
	});
	expect(calls).toHaveLength(7);
	expect(slept).toEqual([5, 5]);
});

/**
 * The classification lives in `focus-callers.ts`; what is asserted here is that it is total.
 * `guardFocus()` both arms the signal/exit restore and decides the target, a captured app, or the
 * fallback when a test app would cause a cascade. A suite's `finally` must restore that decision,
 * not a second raw capture, or it bypasses the refusal. The set is read from disk, so a new suite
 * fails until it is wired: the old list only checked that twelve named files contained a string,
 * which is why a suite calling neither guard nor restore was invisible to it.
 */
test("every GUI-launching script restores the guard's target, not a raw capture", async () => {
	for (const file of LAUNCHERS) {
		const text = await Bun.file(new URL(`../${file}`, import.meta.url)).text();
		expect(text, `${file} calls guardFocus()`).toContain("guardFocus();");
		expect(harnessImports(text), `${file} imports guardFocus from the harness`).toContain(
			"guardFocus",
		);
		expect(text, `${file} captures the guard's decision`).toContain(
			"const frontmost = guardFocus();",
		);
		if (file === "e2e.ts") {
			expect(text, `${file} restores that decision`).toContain(
				"restoreFocusVerified(frontmost, { activated: true })",
			);
		} else {
			expect(text, `${file} restores that decision`).toContain("restoreFocus(frontmost)");
		}
		expect(text, `${file} has no bare restoreFocus()`).not.toMatch(/await restoreFocus\(\);/);
	}
});

test("every top-level script is classified: a launcher, or an exemption with its reason", async () => {
	const onDisk = (await readdir(new URL("../", import.meta.url)))
		.filter((name) => name.endsWith(".ts"))
		.sort();
	const exempt = EXEMPT.flatMap((group) => group.files);
	// The table also names nested helper modules, which this top-level scan does not see. Both
	// directions in one equality: an unclassified file fails, and so does a stale entry that
	// names nothing on disk. A file in both lists shows up as a length mismatch, not a silent pass.
	expect([...LAUNCHERS, ...exempt.filter((file) => !file.includes("/"))].sort()).toEqual(onDisk);
	for (const group of EXEMPT) {
		expect(group.reason.length, `${group.files[0]} says why it is exempt`).toBeGreaterThan(40);
	}
	for (const file of exempt) {
		const text = await Bun.file(new URL(`../${file}`, import.meta.url)).text();
		expect(text, `${file} is exempt, so it must not arm the guard too`).not.toContain(
			"guardFocus()",
		);
	}
});

test("one-off probe shells restore the captured app, not a hardcoded Ghostty", async () => {
	for (const file of ["probe-notif.sh", "probe-vite.sh"]) {
		const text = await Bun.file(new URL(`../${file}`, import.meta.url)).text();
		expect(text, `${file} captures the frontmost app`).toContain("FRONTMOST=");
		expect(text, `${file} restores that app`).toContain('"${FRONTMOST:-Ghostty}"');
		expect(text, `${file} has no hardcoded target`).not.toContain("open -a Ghostty");
	}
});


test("two captures of the same app compare equal by name, not by identity", async () => {
	const { runner } = recorder(ok("Brave\n"), ok("false"), ok("Brave\n"), ok("false"));
	const { captureFrontmost } = makeFocus(runner, "darwin");
	const first = await captureFrontmost();
	const second = await captureFrontmost();
	expect(first).not.toBe(second);
	expect(first?.name).toBe(second?.name);
	expect(first?.name === second?.name).toBe(true);
});
