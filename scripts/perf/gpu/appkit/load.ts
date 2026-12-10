/** Load readings and the PID ledger for the AppKit first-frame runner. */
import { dlopen, FFIType } from "bun:ffi";

const CLOCK_UPTIME_RAW = 8;
const lib = dlopen("libSystem.B.dylib", {
	clock_gettime_nsec_np: { args: [FFIType.u32], returns: FFIType.u64 },
});

/** The same clock the child stamps with, so exec->main shares one time base. */
export function rawClock(): number {
	const value = lib.symbols.clock_gettime_nsec_np(CLOCK_UPTIME_RAW) as
		| number
		| bigint;
	return typeof value === "bigint" ? Number(value) : value;
}

export interface Load {
	one: number;
	five: number;
}

export function loadNow(): Load {
	const proc = Bun.spawnSync(["sysctl", "-n", "vm.loadavg"], {
		stdout: "pipe",
	});
	const numbers = new TextDecoder()
		.decode(proc.stdout)
		.replace(/[{}]/g, " ")
		.trim()
		.split(/\s+/)
		.map(Number);
	return { one: numbers[0] ?? Number.NaN, five: numbers[1] ?? Number.NaN };
}

/** Every spawned PID, killed by number; an assumed substring is how a probe leaks a process. */
export function makeLedger(): {
	track: (pid: number) => void;
	killAll: () => void;
} {
	const pids: number[] = [];
	return {
		track: (pid: number) => {
			pids.push(pid);
		},
		killAll: () => {
			for (const pid of pids) {
				try {
					process.kill(pid, "SIGKILL");
				} catch {
					// Already reaped; a dead PID cannot be reported.
				}
			}
		},
	};
}
