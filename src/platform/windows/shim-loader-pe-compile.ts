/**
 * Compiler discovery and a bounded compile for the Windows PE proof. Split out
 * of shim-loader-pe.test.ts so the proof stays under the 200-line gate.
 */

// Probing must RUN the tool. `Bun.which` alone finds Windows app aliases and
// broken shims that cannot start, which earlier read as `exitCode === null`
// with empty stderr. `cl` has no `--version`: `/Bv` is its version report, and
// it ends with D8003 (no source file), so exit 2 still proves the compiler ran.
// `clang --version` exits 0. Keep each resolved path: a bare Windows name can
// point at a different shim than the one the probe proved runnable. clang is
// first because it passed this gate on main; cl stays a validated fallback.
export interface CompileCandidate {
	driver: "cl" | "clang";
	path: string;
}

export interface DriverProbe {
	candidates: CompileCandidate[];
	details: string[];
}

export function probeDriver(): DriverProbe {
	const candidates: CompileCandidate[] = [];
	const details: string[] = [];
	for (const name of ["clang", "cl"] as const) {
		const path = Bun.which(name);
		if (path === null || path === undefined) continue;
		const args = name === "cl" ? ["/Bv"] : ["--version"];
		const result = Bun.spawnSync([path, ...args], {
			stdin: "ignore",
			stdout: "pipe",
			stderr: "pipe",
		});
		const output = `${result.stdout.toString()}\n${result.stderr.toString()}`.trim();
		const ran =
			name === "cl"
				? result.exitCode !== null &&
					output.includes("Microsoft (R) C/C++ Optimizing Compiler Version")
				: result.exitCode === 0 && output !== "";
		if (ran) {
			candidates.push({ driver: name, path });
			continue;
		}
		details.push(`${name}: exit ${String(result.exitCode)}, output ${JSON.stringify(output)}`);
	}
	return { candidates, details };
}

// A compiler's link step can outlive the harness's 5 s test budget. Own the
// wait, drain both streams, and put the compiler's own words in the failure.
// The pattern comes from butter-src/src/native/build.ts:139-151 (async spawn,
// both streams piped and drained before awaiting exited).
export const COMPILE_TIMEOUT_MS = 30_000;

export async function runCompile(command: string[]): Promise<void> {
	const started = Date.now();
	const child = Bun.spawn(command, {
		stdin: "ignore",
		stdout: "pipe",
		stderr: "pipe",
		timeout: COMPILE_TIMEOUT_MS,
	});
	// A killed cl can leave link.exe holding the inherited stdout pipe open, so
	// bound the stream reads too; an open handle must not become a hang.
	let timer: ReturnType<typeof setTimeout> | undefined;
	const bounded = new Promise<[string, string, number | null]>((resolve) => {
		timer = setTimeout(() => resolve(["", "", null]), COMPILE_TIMEOUT_MS + 1_000);
	});
	try {
		const [stdout, stderr, exitCode] = await Promise.race([
			Promise.all([
				new Response(child.stdout).text(),
				new Response(child.stderr).text(),
				child.exited,
			]),
			bounded,
		]);
		const output = `${stdout}\n${stderr}`.trim();
		const ms = String(Date.now() - started);
		if (exitCode !== 0)
			throw new Error(`${command[0]} exit ${String(exitCode)} in ${ms}ms\n${output}`);
		console.warn(`crust: shim compile ok in ${ms}ms: ${output}`);
	} finally {
		if (timer !== undefined) clearTimeout(timer);
		child.kill();
	}
}
