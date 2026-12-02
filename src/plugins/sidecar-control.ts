/**
 * `crust:sidecar` — spawn a declared binary and own the one live-child registry. `spawn` inserts;
 * `sidecar-commands.ts` reads the same map for `write`/`list`/`kill`, so an id is never a no-op.
 */

import { existsSync } from "node:fs";
import { dirname } from "node:path";

import { childEnv } from "./child-env";
import { groupAlive, markGrouped, trackGroupedChild } from "./shell-group";
import { createLineRing, createQuiet, drain } from "./shell-stream";
import { type LiveSidecar, makeControlCommands } from "./sidecar-commands";
import { resolveSidecar } from "./sidecar-locate";
import {
	bunSpawn,
	KILL_GRACE_MS,
	SIDECAR_DRAIN_CEILING_MS,
	SIDECAR_DRAIN_QUIET_MS,
} from "./sidecar-process";
import type {
	SidecarChild,
	SidecarCommands,
	SidecarExit,
	SidecarOptions,
	SidecarStdout,
} from "./sidecar-types";

const text = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export function makeSidecarCommands(config: {
	dir: string;
	names: Set<string>;
	options: SidecarOptions;
}): SidecarCommands {
	const { dir, names, options } = config;
	const spawnChild = options.spawn ?? bunSpawn;
	const grace = options.killGraceMs ?? KILL_GRACE_MS;
	const running = new Map<string, LiveSidecar>();
	let next = 0;

	const spawn: SidecarCommands["spawn"] = async (args, ctx) => {
		if (typeof args !== "object" || args === null || typeof args.name !== "string") {
			return {
				ok: false,
				code: "invalid-args",
				message: "sidecar.spawn needs { name }",
			};
		}
		const name = args.name;
		if (!names.has(name)) {
			return {
				ok: false,
				code: "sidecar-not-declared",
				message: `sidecar.spawn: ${JSON.stringify(name)} is not in build.sidecars (declared: ${[...names].join(", ") || "none"})`,
			};
		}
		const target = resolveSidecar(dir, name);
		if (target === undefined) {
			return {
				ok: false,
				code: "sidecar-path-escape",
				message: `sidecar.spawn: ${JSON.stringify(name)} escapes the bundle directory ${dir}`,
			};
		}
		if (!existsSync(target)) {
			return {
				ok: false,
				code: "sidecar-missing",
				message: `sidecar.spawn: ${JSON.stringify(name)} was declared but its binary is missing at ${target}`,
			};
		}
		const argv = args.args ?? [];
		if (!Array.isArray(argv) || argv.some((arg) => typeof arg !== "string")) {
			return {
				ok: false,
				code: "invalid-args",
				message: 'sidecar.spawn: "args" must be an array of strings',
			};
		}
		let child: SidecarChild;
		try {
			child = spawnChild([target, ...argv], {
				// A sidecar may resolve resources beside its own executable, so its cwd is its directory.
				cwd: dirname(target),
				env: childEnv(undefined, options.envPassthrough),
				detached: process.platform !== "win32",
			});
		} catch (error) {
			return {
				ok: false,
				code: "sidecar-missing",
				message: `sidecar.spawn: ${JSON.stringify(name)} could not start: ${text(error)}`,
			};
		}
		const id = `sidecar-${++next}`;
		const live: LiveSidecar = {
			id,
			name,
			pid: child.pid,
			startedAt: Date.now(),
			child,
		};
		running.set(id, live);
		// A fake spawner owns a made-up pid and is driven by its test; it must not enter the
		// process-wide reap set, nor receive a negative-pid signal that could hit another group.
		if (options.spawn === undefined) {
			markGrouped(child as never);
			trackGroupedChild(child);
		}
		// One bounded line ring and one quiet signal per sidecar: ordinary bursts are kept, a flood
		// cannot turn events into an unbounded stream, and both readers stop after the exit ceiling.
		const quiet = createQuiet(
			options.drainQuietMs ?? SIDECAR_DRAIN_QUIET_MS,
			options.drainCeilingMs ?? SIDECAR_DRAIN_CEILING_MS,
		);
		const emitStream = (stream: SidecarStdout["stream"]) => (line: string) =>
			ctx.emit("sidecar-stdout", {
				id,
				name,
				stream,
				text: line,
			} satisfies SidecarStdout);
		// A sidecar's sink is a page event stream too, so the same budget and the same notice apply.
		const emitTruncated =
			(stream: SidecarStdout["stream"]) => (emitted: number, dropped: number) =>
				ctx.emit("sidecar-truncated", {
					id,
					name,
					stream,
					emitted,
					dropped,
				});
		void Promise.all([
			drain(
				child.stdout,
				createLineRing(),
				emitStream("stdout"),
				quiet,
				true,
				emitTruncated("stdout"),
			),
			drain(
				child.stderr,
				createLineRing(),
				emitStream("stderr"),
				quiet,
				true,
				emitTruncated("stderr"),
			),
		]).then(
			() => quiet.done(),
			() => quiet.done(),
		);
		void child.exited.then(
			() => quiet.exited(),
			() => quiet.exited(),
		);
		const finish = () => {
			// Keep the record for the pending escalation while descendants still hold the group.
			if (live.killTimer !== undefined && groupAlive(child)) return;
			if (live.killTimer !== undefined) clearTimeout(live.killTimer);
			running.delete(id);
		};
		void child.exited
			.then((code) => {
				void quiet.wait();
				finish();
				const signal = child.signalCode;
				ctx.emit("sidecar-exit", {
					id,
					name,
					code: signal === null ? code : null,
					signal,
				} satisfies SidecarExit);
			})
			.catch((error: unknown) => {
				void quiet.wait();
				finish();
				void error;
			});
		return { ok: true, id, name, pid: child.pid };
	};

	return { spawn, ...makeControlCommands({ running, names, grace }) };
}
