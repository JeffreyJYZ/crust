import type { FsPort } from "../drop/materialise";
import type { PathListEntry, PathPort } from "../drop/from-path";
import type { ShellPort, ShellResult } from "./types";

export function createFsPort(): FsPort & PathPort {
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
		list: async (path) => {
			if (!invoke) throw new Error("no bridge");
			const r = (await invoke("fs", "list", { path })) as { entries: PathListEntry[] };
			return r.entries;
		},
		remove: async (path, recursive) => { if (!invoke) throw new Error("no bridge"); await invoke("fs", "remove", { path, recursive }); },
	};
}

/**
 * The app's own directory as an absolute path, read from the bridge's fs for ".".
 * Relative pipeline paths are project-relative for fs, but shell resolves a cwd
 * against shell.cwdRoot, so the pipeline is handed absolute work/out dirs.
 */
export async function projectRoot(): Promise<string | undefined> {
	const crust = (window as unknown as { crust?: { invoke: (...a: unknown[]) => Promise<unknown> } }).crust;
	if (!crust?.invoke) return undefined;
	const info = (await crust.invoke("fs", "stat", { path: "." })) as { path: string };
	return info.path.replace(/\/$/, "");
}

export function createShellPort(): ShellPort {
	const crust = (window as unknown as { crust?: { invoke: (...a: unknown[]) => Promise<unknown> } }).crust;
	const invoke = crust?.invoke;
	// shell.cwdRoot resolves a relative cwd against itself, not against the project, so
	// a work dir like ".work" would point outside the app. Resolve it against the app root,
	// which fs reports for ".".
	let appRoot: string | undefined;
	const absoluteCwd = async (cwd: string): Promise<string> => {
		if (cwd.startsWith("/")) return cwd;
		if (!invoke) throw new Error("no bridge");
		if (appRoot === undefined) {
			const info = (await invoke("fs", "stat", { path: "." })) as { path: string };
			appRoot = info.path.replace(/\/$/, "");
		}
		return `${appRoot}/${cwd}`;
	};
	const port: ShellPort & { lastId?: string } = {
		run: async (program, args, cwd, onLine) => {
			if (!invoke) throw new Error("no bridge");
			const { id } = (await invoke("shell", "spawn", { program, args, cwd: await absoluteCwd(cwd), stdin: "ignore" })) as { id: string };
			port.lastId = id;
			let result: ShellResult = { exitCode: null, signal: null, stdout: "", stderr: "" };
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
