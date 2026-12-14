import type { ShellPort } from "./types";

export async function cancelRun(shell: ShellPort, id: string): Promise<{ signal: string | null; stdout: string; stderr: string }> {
	await shell.kill(id);
	let out = { exitCode: null as number | null, signal: null as string | null, stdout: "", stderr: "" };
	for (;;) {
		const r = await (shell as unknown as { output?: (a: { id: string }) => Promise<{ exitCode: number | null; signal: string | null; stdout: string; stderr: string }> }).output?.({ id });
		if (!r) break;
		out = r;
		if (r.signal !== null || r.exitCode !== null) break;
	}
	return { signal: out.signal, stdout: out.stdout, stderr: out.stderr };
}