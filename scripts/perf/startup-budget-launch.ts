/** Spawn one budget child, capture its output, and never let it hang the run. */
export interface Launch {
	code: number;
	stdout: string;
	stderr: string;
}

export interface LaunchOptions {
	cwd?: string;
	env?: Record<string, string>;
	timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 30_000;

export async function launch(cmd: string[], options: LaunchOptions = {}): Promise<Launch> {
	const child = Bun.spawn({
		cmd,
		cwd: options.cwd ?? process.cwd(),
		env: { ...process.env, ...options.env },
		stdout: "pipe",
		stderr: "pipe",
	});
	const timer = setTimeout(
		() => child.kill("SIGTERM"),
		options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
	);
	try {
		const [stdout, stderr, code] = await Promise.all([
			new Response(child.stdout).text(),
			new Response(child.stderr).text(),
			child.exited,
		]);
		return { code, stdout, stderr };
	} finally {
		clearTimeout(timer);
	}
}

/**
 * The environment the shipped app arm launches under. The two probe flags are
 * the fixture entry's occlusion gate (`probe-occlusion.ts`): set only here, by
 * the launcher that spawns the binary, never written into the bundle or the
 * config, so a normal user launch of a shipped app cannot turn the private
 * occlusion selector on.
 */
export function appArmEnv(path: string, label: string): Record<string, string> {
	return {
		CRUST_STARTUP_OUT: path,
		CRUST_STARTUP_LABEL: label,
		CRUST_TEST: "1",
		CRUST_STARTUP_PROBE_OCCLUSION: "1",
	};
}

/** The last non-empty line of a child's output, trimmed for an error message. */
export function tail(text: string): string {
	const lines = text
		.trim()
		.split("\n")
		.filter((line) => line.trim().length > 0);
	return (lines.at(-1) ?? "").trim().slice(0, 200);
}
