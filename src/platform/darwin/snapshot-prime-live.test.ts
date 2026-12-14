/**
 * The real picture the harness-only opt-in exists for, driven in a CHILD process: a WKWebView in a
 * window at -4000,-4000 that has never been composited, idled 3000 ms so WebKit has stopped drawing.
 * The child never activates, orders online or changes a Space, so the human sees nothing; keeping
 * AppKit there also stops this test from marking the menu suite's fresh-process state as installed.
 */
import { describe, expect, test } from "bun:test";
import { join } from "node:path";

const live = process.platform === "darwin";

interface Row {
	mode?: string;
	ready?: number;
	before?: Record<string, number>;
	after?: Record<string, number>;
	ms?: number;
	width?: number;
	height?: number;
	opaque?: number;
	colours?: number;
	scale?: number;
	error?: string;
	secondCaptureComposited?: number;
	second?: string;
	result?: string;
	unreachable?: string;
}

/** One launch per mode, because a second capture supersedes the first and a state cannot be undone. */
async function probe(mode: string): Promise<Row> {
	const root = join(import.meta.dir, "..", "..", "..");
	const child = Bun.spawn(["bun", "scripts/capture-prime-probe.ts", mode], {
		cwd: root,
		stdout: "pipe",
		stderr: "pipe",
	});
	const timeout = setTimeout(() => child.kill(), 60_000);
	const [stdout, stderr, exitCode] = await Promise.all([
		new Response(child.stdout).text(),
		new Response(child.stderr).text(),
		child.exited,
	]);
	clearTimeout(timeout);
	const line = stdout
		.split("\n")
		.map((part) => part.trim())
		.filter((part) => part.startsWith("{"))
		.at(-1);
	if (line === undefined) {
		throw new Error(
			`prime probe ${mode} printed no JSON (exit ${exitCode}): ` + stderr.slice(-400),
		);
	}
	return JSON.parse(line) as Row;
}

// The three probes are independent (each builds its own never-composited window), so run them
// together instead of paying three sequential process startups and idle waits.
const capturePromise = probe("capture");
const capturePromise2 = probe("capture");
const evalPromise = probe("eval");

describe.skipIf(!live)("window.capture prime on a real never-composited view", () => {
	test("returns real pixels and restores every native fact", async () => {
		const row = await capturePromise;
		expect(row.unreachable).toBeUndefined();
		expect(row.error).toBe("");
		expect(row.scale).toBeGreaterThanOrEqual(1);
		expect(row.width).toBe(480 * (row.scale ?? 0));
		expect(row.height).toBe(320 * (row.scale ?? 0));
		expect(row.opaque).toBeGreaterThan(0);
		expect(row.colours).toBeGreaterThan(1);
		expect(row.before?.composited).toBe(0);
		// Frame, alpha, visibility, Space membership, the composited bit and the holder count all
		// come back exactly where they started; the capture did not move the window at all.
		for (const key of [
			"x",
			"y",
			"w",
			"h",
			"alpha",
			"visible",
			"onActiveSpace",
			"composited",
			"holds",
		])
			expect(row.after?.[key], key).toBe(row.before?.[key]);
	}, 60_000);

	/**
	 * Prime is one-shot: the primed capture restores the composited bit, so a later capture must
	 * still see it cleared. The old `second` expectation encoded that such a capture stalls; the
	 * stall was the missing event service, and with every pump tick dequeuing it now answers. That
	 * makes `second` a platform-dependent observation, not a property, so it is not asserted here.
	 */
	test("a second capture that did not ask for prime sees the bit cleared", async () => {
		const row = await capturePromise2;
		expect(row.secondCaptureComposited).toBe(0);
	}, 60_000);

	/**
	 * The old control arm asserted that an unprimed eval stalls. That stall was the missing event
	 * service, not a property of prime: after every pump tick began dequeuing, CI saw that control
	 * settle while this macOS still stalls at the 2500 ms deadline. The comparison therefore no
	 * longer discriminates anything portable, so it is deleted rather than flipped to a green that
	 * proves nothing. The stable claim left here is that the prime override still lets an eval
	 * settle promptly on a never-composited view.
	 */
	test("prime lets an eval settle on a never-composited view", async () => {
		const primed = await evalPromise;
		expect(primed.result).toBe("settled:ok");
		expect(primed.ms).toBeLessThan(1500);
	}, 60_000);
});
