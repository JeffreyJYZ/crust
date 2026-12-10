/**
 * Process and CPU helpers for the frame-attribution sampler. `proc_pid_rusage` gives exact
 * cumulative CPU counters for any same-user pid, which is what lets the sampler charge WebKit's
 * WebContent and GPU processes separately. The rest is `ps` and `osascript` plumbing kept out of
 * the sampler so each file has one responsibility.
 */
import { dlopen, FFIType, ptr } from "bun:ffi";
import { makeRusageReader } from "../../../src/cli/perf/cpu-rusage.ts";

const libsystem = dlopen("libSystem.B.dylib", {
	proc_pid_rusage: {
		args: [FFIType.i32, FFIType.i32, FFIType.ptr],
		returns: FFIType.i32,
	},
	mach_timebase_info: { args: [FFIType.ptr], returns: FFIType.i32 },
});
const libproc = libsystem.symbols as unknown as {
	proc_pid_rusage: (p: number, f: number, b: number) => number;
	mach_timebase_info: (b: number) => number;
};

/** Cumulative CPU for one pid, or undefined when libproc refuses it. */
export const rusage = makeRusageReader({
	proc_pid_rusage: (pid, flavor, buffer) =>
		libproc.proc_pid_rusage(pid, flavor, ptr(buffer) as never),
	mach_timebase_info: (buffer) =>
		libproc.mach_timebase_info(ptr(buffer) as never),
});

const psLines = (): string[] =>
	Bun.spawnSync({
		cmd: ["ps", "-axo", "pid=,ppid=,command="],
		stdout: "pipe",
	})
		.stdout.toString()
		.split("\n")
		.filter((line) => line.trim() !== "");

/** WebKit XPC pids alive right now, split by service. */
export function webkitNow(): { gpu: number[]; web: number[] } {
	const gpu: number[] = [];
	const web: number[] = [];
	for (const line of psLines()) {
		const match = line.trim().match(/^(\d+)\s+\d+\s+(.+)$/);
		if (match === null) continue;
		const pid = Number(match[1]);
		const command = match[2] ?? "";
		if (command.includes("com.apple.WebKit.GPU")) gpu.push(pid);
		else if (command.includes("com.apple.WebKit.WebContent")) web.push(pid);
	}
	return { gpu, web };
}

/** Children this process could leave behind; the helpers a snapshot itself spawns are not. */
export function children(): number[] {
	const found: number[] = [];
	for (const line of psLines()) {
		const match = line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/);
		if (match === null) continue;
		if (Number(match[2]) !== process.pid) continue;
		if (/^\s*\(?(ps|pgrep|sysctl|osascript)\b/.test(match[3] ?? ""))
			continue;
		found.push(Number(match[1]));
	}
	return found;
}

export const alive = (pid: number): boolean =>
	Bun.spawnSync({
		cmd: ["ps", "-p", String(pid), "-o", "pid="],
		stdout: "pipe",
	})
		.stdout.toString()
		.trim() !== "";

export function kill(pid: number): void {
	try {
		process.kill(pid, "SIGTERM");
	} catch {
		// Already gone.
	}
}

/** The human's frontmost app, read-only. Never used to activate or restore. */
export function frontmost(): string {
	const proc = Bun.spawnSync({
		cmd: [
			"osascript",
			"-e",
			'tell application "System Events" to get name of first process whose frontmost is true',
		],
		stdout: "pipe",
		stderr: "pipe",
	});
	return proc.exitCode === 0
		? proc.stdout.toString().trim()
		: `unavailable rc=${proc.exitCode}`;
}
