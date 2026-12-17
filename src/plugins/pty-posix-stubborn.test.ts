/**
 * Real `Bun.Terminal` proof of the POSIX close: a child that ignores HUP and TERM, and a
 * descendant in its process group, are both gone after `close`. Every pid is recorded before the
 * assertion and killed in `finally`; the sleeps are bounded and the waits have hard deadlines.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PtyTerminal } from "./pty-backend";
import { posixPtyBackend } from "./pty-posix";

function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

/** A signalled child can linger as a zombie for a moment before init reaps it. */
async function gone(pid: number, ms = 1000): Promise<boolean> {
	const deadline = performance.now() + ms;
	while (performance.now() < deadline) {
		if (!alive(pid)) return true;
		await Bun.sleep(25);
	}
	return !alive(pid);
}

async function until(check: () => boolean, ms = 2000): Promise<boolean> {
	const deadline = performance.now() + ms;
	while (performance.now() < deadline) {
		if (check()) return true;
		await Bun.sleep(25);
	}
	return check();
}

function open(): { term: PtyTerminal; text: () => string } {
	let output = "";
	const env = Object.fromEntries(
		Object.entries(process.env).filter(
			(entry): entry is [string, string] => entry[1] !== undefined,
		),
	);
	const term = posixPtyBackend().open({
		shell: "/bin/sh",
		cols: 80,
		rows: 24,
		cwd: tmpdir(),
		env,
		onData: (bytes) => {
			output += Buffer.from(bytes).toString("utf8");
		},
	});
	return { term, text: () => output };
}

async function ready(term: PtyTerminal, text: () => string): Promise<void> {
	term.write("trap '' HUP TERM; echo PTY_READY; exec sleep 5\n");
	expect(await until(() => text().includes("PTY_READY"))).toBe(true);
	// Give `exec` a moment to replace the shell before the pid is checked.
	await Bun.sleep(200);
}

describe("a stubborn POSIX pty child", () => {
	test("is gone after close, and its exit promise settles", async () => {
		const pids: number[] = [];
		let term: PtyTerminal | undefined;
		try {
			const opened = open();
			term = opened.term;
			pids.push(term.pid);
			await ready(term, opened.text);
			expect(alive(term.pid)).toBe(true);
			const closing = term.close();
			// The promise is pending at ms:0; a synchronous `closed: true` would be a lie here.
			expect(alive(term.pid)).toBe(true);
			expect(await closing).toBe("clean");
			expect(alive(term.pid)).toBe(false);
		} finally {
			for (const pid of pids) {
				try {
					process.kill(pid, "SIGKILL");
				} catch {
					// Already gone.
				}
			}
			void term?.close().catch(() => {});
		}
	});

	test("a descendant in the signalled group is gone too", async () => {
		const dir = mkdtempSync(join(tmpdir(), "crust-pty-grp-"));
		const pidfile = join(dir, "child.pid");
		const script = join(dir, "stubborn.sh");
		const pids: number[] = [];
		let term: PtyTerminal | undefined;
		try {
			writeFileSync(
				script,
				`#!/bin/sh\ntrap '' HUP TERM\nsleep 5 &\necho $! > "${pidfile}"\nwait\n`,
				{ mode: 0o700 },
			);
			const opened = open();
			term = opened.term;
			pids.push(term.pid);
			// `set +m` keeps the background job in the direct child's process group; with monitor
			// mode on, sh puts it in a new group that the group signal cannot reach.
			term.write(`set +m; sh "${script}" & trap '' HUP TERM; echo PTY_READY; exec sleep 5\n`);
			expect(await until(() => opened.text().includes("PTY_READY"))).toBe(true);
			expect(await until(() => existsSync(pidfile))).toBe(true);
			await Bun.sleep(200);
			const descendant = Number(readFileSync(pidfile, "utf8").trim());
			expect(descendant).toBeGreaterThan(0);
			pids.push(descendant);
			expect(alive(term.pid)).toBe(true);
			expect(alive(descendant)).toBe(true);
			const closing = term.close();
			expect(alive(term.pid)).toBe(true);
			expect(alive(descendant)).toBe(true);
			expect(await closing).toBe("clean");
			expect(await gone(term.pid)).toBe(true);
			expect(await gone(descendant)).toBe(true);
		} finally {
			for (const pid of pids) {
				try {
					process.kill(pid, "SIGKILL");
				} catch {
					// Already gone.
				}
			}
			void term?.close().catch(() => {});
			rmSync(dir, { recursive: true, force: true });
		}
	}, 15000);
});
