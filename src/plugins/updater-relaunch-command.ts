/** The `updater.relaunch` command body: the own-bundle gate and its typed answer. */

import {
	invalidArguments,
	notAppBundle,
	platformFailure,
	type UpdaterError,
	type UpdaterFailure,
} from "./updater-args";
import { ownBundleFailure } from "./updater-bundle";
import type { BundleArgs, RelaunchResult, UpdaterAdapter } from "./updater-types";

/** The same launcher `install` uses once its swap has landed. */
export type Launch = (appPath: string) => Promise<UpdaterError | undefined>;

export async function runRelaunch(
	args: BundleArgs,
	adapter: UpdaterAdapter,
	start: Launch,
	platform: string,
	execPath: string = process.execPath,
): Promise<RelaunchResult | UpdaterFailure> {
	if (platform !== "darwin") return platformFailure("relaunch", platform);
	const appPath = (args as { appPath?: unknown } | null)?.appPath;
	if (typeof appPath !== "string" || appPath.trim() === "") {
		return invalidArguments("relaunch", "needs { appPath }", args);
	}
	if (!(await adapter.isAppBundle(appPath))) {
		return notAppBundle(appPath, "is not an existing .app directory", "relaunch");
	}
	const refused = await ownBundleFailure(appPath, execPath, "relaunch");
	if (refused !== undefined) return refused;
	// This process still holds the single-instance lock (when that plugin is on, which is the
	// default) and does not exit, so `open -n` of the new bundle lands on a process that already
	// owns the lock: the child asks this one to come forward and exits before any window opens.
	// Launching it here would therefore report success while the running code never changes. The
	// honest answer is a refusal; the caller must quit this process and launch the bundle itself.
	void start;
	return {
		ok: false,
		code: "relaunch-failed",
		message:
			"crust: updater.relaunch: the bundle is in place but this process is still running " +
			"and keeps the single-instance lock, so a launched copy is swallowed and the running " +
			"code does not change; quit this process, then launch the bundle",
		path: appPath,
	};
}
