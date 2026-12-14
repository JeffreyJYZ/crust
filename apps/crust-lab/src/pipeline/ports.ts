import type { FsPort } from "../drop/materialise";
import type { ShellPort, ShellResult } from "./types";

export function createFsPort(): FsPort {
	const crust = (window as unknown as { crust?: { invoke: (...a: unknown[]) => Promise<unknown> } }).crust;
	const invoke = crust?.invoke;
	return {
		mkdir: async (path) => { if (!invoke) throw new Error("no bridge"); await invoke("fs", "mkdir", { path }); },
		write: async (path, bytes) => { if (!invoke) throw new Error("no bridge"); await invoke("fs", "writeBinary", { path, bytes }); },
		read: async (path) => {
			if (!invoke) throw new Error("no bridge");
			const r = (await invoke("fs", "readBinary", { path })) as Uint8Array;
			return r;
		},
		remove: async (path, recursive) => { if (!invoke) throw new Error("no bridge"); await invoke("fs", "remove", { path, recursive }); },
	};
}

export function createShellPort(): ShellPort {
	const crust = (window as unknown as { crust?: { invoke: (...a: unknown[]) => Promise<unknown> } }).crust;
	const invoke = crust?.invoke;
	const port: ShellPort & { lastId?: string } = {
		run: async (program, args, cwd, onLine) => {
			if (!invoke) throw new Error("no bridge");
			const { id } = (await invoke("shell", "spawn", { program, args, cwd, stdin: "ignore" })) as { id: string };
			port.lastId = id;
			// poll output
			let result: ShellResult = { exitCode: null, signal: null, stdout: "", stderr: "" };
			// simple loop
			for (;;) {
				const out = (await invoke("shell", "output", { id })) as {
					ok: true; stdout: string; stderr: string; exitCode: number | null; signal: string | null; timedOut?: true;
				};
				if (out.stdout) out.stdout.split("\n").forEach(onLine);
				result = { exitCode: out.exitCode, signal: out.signal, stdout: out.stdout, stderr: out.stderr };
				if (out.exitCode !== null || out.signal !== null) break;
				if (out.timedOut) break;
			}
			return result;
		},
		kill: async (id) => { if (!invoke) return; await invoke("shell", "kill", { id }); },
	};
	return port;
}