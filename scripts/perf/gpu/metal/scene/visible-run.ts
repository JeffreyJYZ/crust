// Orchestrates one visible probe and owns the focus restore. The probe never restores focus itself: it
// is still alive when its window closes, and a dying app can take focus back. Order here is capture,
// spawn, wait for the process to exit, activate unconditionally, then read the frontmost app back.
import { existsSync } from "node:fs";
import { join } from "node:path";

const argv = process.argv.slice(2);
const flag = (name: string, fallback: string): string => {
	const at = argv.indexOf(`--${name}`);
	const next = argv[at + 1];
	return at >= 0 && next !== undefined ? next : fallback;
};

if (process.env.CRUST_SCENE_VISIBLE !== "1" || !argv.includes("--visible")) {
	console.error(
		"refused: a visible run needs both --visible and CRUST_SCENE_VISIBLE=1",
	);
	process.exit(4);
}
const binary = flag(
	"binary",
	join(import.meta.dir, "build/MetalScene.app/Contents/MacOS/MetalScene"),
);
const row = flag("row", "batched");
const width = flag("width", "1800");
const height = flag("height", "1200");
const lockPath = join(process.env.TMPDIR ?? "/tmp", "crust-visible.lock");
if (existsSync(lockPath)) {
	console.error(`refused: ${lockPath} exists, another lane is visible`);
	process.exit(6);
}

type Front = {
	frontmost: string;
	bundleID: string;
	pid: number;
	mode?: string;
	activated?: boolean;
	refused?: string;
	restored?: boolean;
};

const call = async (args: string[]): Promise<Front> => {
	const proc = Bun.spawn({
		cmd: [binary, ...args],
		stdout: "pipe",
		stderr: "pipe",
	});
	const text = (await new Response(proc.stdout).text()).trim();
	await proc.exited;
	const line = text
		.split("\n")
		.reverse()
		.find((l) => l.startsWith("{"));
	if (!line)
		throw new Error(
			`no JSON from ${args.join(" ")}: ${text.slice(0, 200)}`,
		);
	return JSON.parse(line) as Front;
};

const before = await call(["--mode", "front"]);
const probe = Bun.spawn({
	cmd: [
		binary,
		"--mode",
		"paced",
		"--row",
		row,
		"--width",
		width,
		"--height",
		height,
		"--visible",
	],
	stdout: "pipe",
	stderr: "pipe",
});
const probeOut = await new Response(probe.stdout).text();
const probeErr = await new Response(probe.stderr).text();
const code = await probe.exited;
const probeLine = probeOut
	.trim()
	.split("\n")
	.reverse()
	.find((l) => l.startsWith("{"));
const result = probeLine
	? (JSON.parse(probeLine) as Record<string, unknown>)
	: { error: probeErr.slice(0, 400) };
const alive = Bun.spawnSync({ cmd: ["pgrep", "-x", "MetalScene"] })
	.stdout.toString()
	.trim();
if (alive !== "") {
	console.error(`probe still running after exit: ${alive}`);
	process.exit(7);
}

// Unconditional: the probe is gone, so whatever it did to focus is finished and the captured app is
// activated without a further test. A refusal is reported, never smoothed over.
const atExit = await call(["--mode", "front"]);
const restore = await call(["--mode", "activate", "--bundle", before.bundleID]);
const after = await call(["--mode", "front"]);

const payload = {
	at: new Date().toISOString(),
	order: "capture, spawn, wait for exit, activate, read back",
	row,
	probeExit: code,
	frontmostBefore: before.frontmost,
	frontmostAtProbeExit: atExit.frontmost,
	probeActivated: atExit.bundleID !== before.bundleID,
	activated: restore.activated ?? false,
	refused: restore.refused ?? "",
	frontmostAfterRestore: after.frontmost,
	restoredToCaptured: after.bundleID === before.bundleID,
	lockPresentAfter: existsSync(lockPath),
	probe: result,
};
console.log(JSON.stringify(payload));
if (!payload.activated) process.exit(8);
if (!payload.restoredToCaptured) process.exit(9);
