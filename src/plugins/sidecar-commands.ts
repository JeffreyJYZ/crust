/**
 * The `write`/`list`/`kill` half of `crust:sidecar`. They share the live-child map with `spawn`
 * (built in `sidecar-control.ts`), so every id resolves against one registry and is never a no-op.
 */

import { groupAlive, signalGroup } from "./shell-group";
import { encoder } from "./sidecar-process";
import type {
	SidecarChild,
	SidecarCommands,
	SidecarFailure,
	SidecarListEntry,
	SidecarWritten,
} from "./sidecar-types";

const text = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** `exitCode` or a signal means the OS has already reaped the child, as in `shell.kill`. */
const departed = (child: SidecarChild): boolean =>
	child.exitCode !== null || child.signalCode !== null;

const unknownId = (id: string): SidecarFailure => ({
	ok: false,
	code: "sidecar-unknown-id",
	message: `sidecar: unknown child id ${JSON.stringify(id)}`,
});

/** After SIGKILL the group lingers until the kernel reaps it, so pruning is bounded and polled. */
const REAP_POLL_MS = 25;
const REAP_CAP_MS = 2000;

/**
 * The exit handler already ran when the daemon died and kept the record for the pending escalation,
 * so it will not prune again. Poll after SIGKILL until the group is empty, then drop the record. The
 * cap keeps a stuck group from holding a list entry forever, and a group that was already gone takes
 * the same prune on the first tick.
 */
const reapAfterKill = (live: LiveSidecar, running: Map<string, LiveSidecar>): void => {
	const deadline = Date.now() + REAP_CAP_MS;
	const check = (): void => {
		if (!running.has(live.id)) return;
		if (departed(live.child) && !groupAlive(live.child)) {
			running.delete(live.id);
			return;
		}
		if (Date.now() > deadline) {
			running.delete(live.id);
			return;
		}
		setTimeout(check, REAP_POLL_MS);
	};
	setTimeout(check, REAP_POLL_MS);
};

export interface LiveSidecar {
	id: string;
	name: string;
	pid: number;
	startedAt: number;
	child: SidecarChild;
	killTimer?: ReturnType<typeof setTimeout>;
}

export function makeControlCommands(deps: {
	running: Map<string, LiveSidecar>;
	names: Set<string>;
	grace: number;
}): Pick<SidecarCommands, "write" | "list" | "kill"> {
	const { running, names, grace } = deps;
	/**
	 * Writes to one child share a stdin stream and its single writer lock. Queue them per child so
	 * an overlapping write never throws from getWriter() while an earlier write still holds it. A
	 * new child gets its own chain; the swallowed tail keeps a failed write out of later writes.
	 */
	const writeChains = new WeakMap<SidecarChild, Promise<unknown>>();

	const write: SidecarCommands["write"] = async (args) => {
		if (typeof args !== "object" || args === null || typeof args.id !== "string") {
			return {
				ok: false,
				code: "invalid-args",
				message: "sidecar.write needs { id, data }",
			};
		}
		const live = running.get(args.id);
		if (live === undefined) return unknownId(args.id);
		const raw: unknown = args.data ?? args.text;
		const bytes =
			typeof raw === "string"
				? encoder.encode(raw)
				: raw instanceof Uint8Array
					? raw
					: undefined;
		if (bytes === undefined) {
			return {
				ok: false,
				code: "invalid-args",
				message: 'sidecar.write: "data" must be a string or Uint8Array',
			};
		}
		const stdin = live.child.stdin;
		if (stdin === null) {
			return {
				ok: false,
				code: "sidecar-write-failed",
				message: `sidecar.write: child ${JSON.stringify(args.id)} has no stdin pipe`,
			};
		}
		const runWrite = async (): Promise<SidecarWritten | SidecarFailure> => {
			try {
				const writer = stdin.getWriter();
				try {
					await writer.write(bytes);
				} finally {
					writer.releaseLock();
				}
			} catch (error) {
				return {
					ok: false,
					code: "sidecar-write-failed",
					message: `sidecar.write: ${text(error)}`,
				};
			}
			return { ok: true, id: args.id, bytes: bytes.byteLength };
		};
		const previous = writeChains.get(live.child) ?? Promise.resolve();
		const next = previous.then(runWrite, runWrite);
		writeChains.set(
			live.child,
			next.then(
				() => undefined,
				() => undefined,
			),
		);
		return next;
	};

	const list: SidecarCommands["list"] = async () => {
		const children: SidecarListEntry[] = [...running.values()].map(
			({ id, name, pid, startedAt }) => ({ id, name, pid, startedAt }),
		);
		return { ok: true, children, names: [...names] };
	};

	const kill: SidecarCommands["kill"] = async (args) => {
		if (typeof args !== "object" || args === null || typeof args.id !== "string") {
			return {
				ok: false,
				code: "invalid-args",
				message: "sidecar.kill needs { id }",
			};
		}
		const live = running.get(args.id);
		if (live === undefined) return unknownId(args.id);
		if (departed(live.child) && !groupAlive(live.child)) {
			// The exit event may not have pruned the record yet; this call kills nothing.
			if (live.killTimer !== undefined) clearTimeout(live.killTimer);
			running.delete(args.id);
			return { ok: true, id: args.id, killed: false };
		}
		try {
			signalGroup(live.child, args.signal ?? "SIGTERM");
		} catch (error) {
			return {
				ok: false,
				code: "sidecar-kill-failed",
				message: `sidecar.kill: ${text(error)}`,
			};
		}
		// A child that ignores SIGTERM gets SIGKILL after the grace. The exit handler clears the
		// timer, so the exit event fires exactly once and no timer outlives the child. A child that
		// left in the meantime is pruned rather than signalled a second time.
		// A repeated kill replaces the pending escalation; clear it so no orphan timer survives.
		if (live.killTimer !== undefined) clearTimeout(live.killTimer);
		live.killTimer = setTimeout(() => {
			if (!running.has(live.id)) return;
			live.killTimer = undefined;
			// A daemon can exit on SIGTERM while its own descendant keeps the group alive.
			if (departed(live.child) && !groupAlive(live.child)) {
				running.delete(live.id);
				return;
			}
			try {
				signalGroup(live.child, "SIGKILL");
			} catch {
				// The group was already gone; the reap is unnecessary.
				running.delete(live.id);
				return;
			}
			reapAfterKill(live, running);
		}, grace);
		return { ok: true, id: args.id, killed: true };
	};

	return { write, list, kill };
}
