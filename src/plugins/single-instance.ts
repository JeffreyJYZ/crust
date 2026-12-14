/**
 * `crust:single-instance`, one running copy per id, Tauri's `single-instance`. The lock is a file named after the id holding the owner's pid, created with `O_EXCL`, so the winner is whoever the filesystem says won; a lock naming a dead pid is stale and is taken over, which is why a crash never locks the user out. The file half, including the compare-and-delete that stops two waiters both winning a stale lock, lives in `single-instance-lock.ts`.
 * Raising the running copy needs a platform that can reach another process, so it arrives as an adapter exactly as `notification` does. A refused acquire is an answer, not a throw: `{ acquired: false, pid }` is the pid to activate, and only a malformed argument throws.
 */

import { CrustError } from "../bridge/errors";
import { definePlugin, type NotImplemented, notImplemented, type PluginDefinition } from "./define";
import {
	type AcquireResult,
	acquire,
	type BeforeTakeover,
	checkPid,
	defaultLockDir,
	lockPath,
	type ReleaseResult,
	release,
} from "./single-instance-lock.ts";

export {
	type AcquireResult,
	defaultLockDir,
	MAX_PID,
	type ReleaseResult,
} from "./single-instance-lock.ts";

export interface SingleInstanceArgs {
	/** The lock's name: an app id, and a single file-name token. */
	id: string;
}

/** Only the status that means the system took the activation. */
const ACTIVATED_STATUS = 0;

export interface ActivateArgs {
	pid: number;
}

/** What an adapter reports: `status` 0 is the only activated value. */
export interface ActivatePost {
	status: number;
	reason: string;
}

/** What `activate` answers. `activated` is the system's word, not the adapter's optimism. */
export interface ActivateResult {
	activated: boolean;
	status: number;
	reason: string;
}

/**
 * The native half of `crust:single-instance`: raise the process that already holds the lock, through `NSRunningApplication` in `platform/darwin/single.ts`.
 */
export interface SingleInstanceAdapter {
	activate(pid: number): ActivatePost | Promise<ActivatePost>;
}

async function activate(
	adapter: SingleInstanceAdapter | undefined,
	rawPid: unknown,
): Promise<ActivateResult | NotImplemented> {
	const pid = checkPid(rawPid);
	if (!adapter) {
		return notImplemented(
			"single-instance.activate needs a platform that can raise another process: pass a SingleInstanceAdapter to createSingleInstancePlugin, since macOS answers through NSRunningApplication -activateWithOptions: and there is no portable equivalent.",
			"NSRunningApplication",
		);
	}
	const post = await adapter.activate(pid);
	return {
		activated: post.status === ACTIVATED_STATUS,
		status: post.status,
		reason: post.reason,
	};
}

export interface SingleInstanceOptions {
	dir?: string; // where the lock files live; tests pass a temp one, the app support dir is the default
	/** The lock this instance was constructed for: `singleInstance.id`, or the runtime's derived id. */
	id?: string;
	adapter?: SingleInstanceAdapter;
	/** Test seam: forces a competing waiter to replace a stale lock mid-acquire. */
	beforeTakeover?: BeforeTakeover;
	/** Test seam: fires after the takeover reads the stale bytes, before it drops them. */
	duringTakeover?: BeforeTakeover;
}

export function createSingleInstancePlugin(options: SingleInstanceOptions = {}): PluginDefinition<
	"single-instance",
	{
		acquire: (args: SingleInstanceArgs) => AcquireResult;
		release: (args: SingleInstanceArgs) => ReleaseResult;
		activate: (args: ActivateArgs) => Promise<ActivateResult | NotImplemented>;
	}
> {
	const dir = options.dir ?? defaultLockDir();
	const expectedId = options.id;
	/** The pid this instance recorded from its own acquire, held or refused. */
	let recordedPid: number | undefined;

	/**
	 * A page value is data, never identity. Malformed ids keep their TypeError; a
	 * well-formed id that is not this launch's lock is a bad-request.
	 */
	const identity = (rawId: unknown): string => {
		lockPath(dir, rawId);
		if (expectedId === undefined || rawId !== expectedId) {
			throw new CrustError(
				"bad-request",
				"single-instance: the lock id comes from config (singleInstance.id or the app id), not from the page",
			);
		}
		return expectedId;
	};

	const activateRecorded = async (rawPid: unknown): Promise<ActivateResult | NotImplemented> => {
		const pid = checkPid(rawPid);
		if (recordedPid === undefined || pid !== recordedPid) {
			throw new CrustError(
				"bad-request",
				"single-instance: activate may only raise the pid this instance recorded from its own lock, not one the page chose",
			);
		}
		return activate(options.adapter, pid);
	};

	return definePlugin({
		name: "single-instance",
		commands: {
			acquire: (args: SingleInstanceArgs) => {
				const result = acquire(
					dir,
					identity(args?.id),
					options.beforeTakeover,
					options.duringTakeover,
				);
				recordedPid = result.pid;
				return result;
			},
			release: (args: SingleInstanceArgs) => release(dir, identity(args?.id)),
			activate: (args: ActivateArgs) => activateRecorded(args?.pid),
		},
	});
}

/** The default registration: the lock works, `activate` is honest about the missing adapter. */
export const singleInstancePlugin = createSingleInstancePlugin();
