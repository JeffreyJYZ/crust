/**
 * Run a scaffolded app, do something while it is alive, then stop it and report both facts.
 *
 * `probe` stops the child the moment its proving line appears, which is exactly too early for a
 * proof that must read the surface *while the app runs*. So this variant hands the caller a callback
 * between "the line matched" and "the process group is signalled", and keeps the same bounded kill:
 * SIGTERM to the group, SIGKILL after a grace period, and a final bounded wait.
 */

import type { ProbeOptions } from "./e2e-harness.ts";

export interface LiveProbe extends ProbeOptions {
	/** Runs while the child is alive. A throw here still stops the child. */
	during: () => Promise<void>;
}

export interface LiveResult {
	stdout: string;
	stderr: string;
	matched: string | null;
	ended: "match" | "exit" | "timeout";
}

/** Signal the child's process group, falling back to the child alone. */
function signalChild(pid: number, signal: NodeJS.Signals): void {
	try {
		process.kill(-pid, signal);
		return;
	} catch {
		// No group (already gone, or not a leader); aim at the child itself.
	}
	try {
		process.kill(pid, signal);
	} catch {
		// Nothing left to signal.
	}
}

function delay(ms: number): Promise<"delay"> {
	return new Promise((resolve) => setTimeout(() => resolve("delay"), ms));
}

/** The full line containing the first match of `pattern`, trimmed. */
function matchedLine(text: string, pattern: RegExp): string | null {
	const found = text.match(pattern);
	if (!found || found.index === undefined) return null;
	const start = text.lastIndexOf("\n", found.index) + 1;
	const end = text.indexOf("\n", found.index);
	return text.slice(start, end === -1 ? undefined : end).trim();
}

export async function runLive(options: LiveProbe): Promise<LiveResult> {
	const child = Bun.spawn({
		cmd: options.command,
		cwd: options.cwd,
		stdin: "ignore",
		stdout: "pipe",
		stderr: "pipe",
		detached: true,
	});

	let stdout = "";
	let stderr = "";
	let matched: string | null = null;
	let settled = false;
	let resolveMatch: (() => void) | null = null;
	const sawMatch = new Promise<void>((resolve) => {
		resolveMatch = resolve;
	});

	const decoder = new TextDecoder();
	const consume = (stream: "out" | "err", chunk: Uint8Array): void => {
		const text = decoder.decode(chunk, { stream: true });
		if (stream === "out") stdout += text;
		else stderr += text;
		if (matched === null) {
			const line = matchedLine(stdout, options.match);
			if (line !== null) {
				matched = line;
				resolveMatch?.();
			}
		}
	};

	const pumping = Promise.all([
		(async () => {
			for await (const chunk of child.stdout) consume("out", chunk);
		})(),
		(async () => {
			for await (const chunk of child.stderr) consume("err", chunk);
		})(),
	]).catch(() => undefined);

	const exited = child.exited.then((status) => {
		settled = true;
		return "exit" as const;
	});

	let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
	const deadline = new Promise<"timeout">((resolve) => {
		deadlineTimer = setTimeout(() => resolve("timeout"), Math.max(0, options.timeoutMs));
	});

	const outcome = await Promise.race([sawMatch.then(() => "match" as const), exited, deadline]);
	if (deadlineTimer !== undefined) clearTimeout(deadlineTimer);

	let ended: LiveResult["ended"];
	try {
		if (outcome === "match") {
			ended = "match";
			// The proof's own read, while the app is alive. A throw must not leak the child.
			try {
				await options.during();
			} finally {
				signalChild(child.pid, "SIGTERM");
				await Promise.race([exited, delay(options.graceMs ?? 5000)]);
				if (!settled) signalChild(child.pid, "SIGKILL");
			}
		} else if (outcome === "exit") {
			ended = "exit";
		} else {
			ended = "timeout";
			signalChild(child.pid, "SIGTERM");
			await Promise.race([exited, delay(2000)]);
			if (!settled) signalChild(child.pid, "SIGKILL");
		}
	} finally {
		await Promise.race([exited, delay(2000)]);
		await Promise.race([pumping, delay(500)]);
	}

	return { stdout, stderr, matched, ended };
}