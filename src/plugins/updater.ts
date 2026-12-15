/**
 * `crust:updater`, check, download, install, relaunch: Tauri's updater minus the installer binary. The three halves it cannot own, the network, the bundle on disk and the launch, sit behind an {@link UpdaterAdapter}, so the default runs on `fetch`, `node:fs` and `open`, and a test swaps in a fake. `install` renames the new bundle over the old, parks the old at `<appPath>.old`, and never runs `codesign`: a replaced process cannot survive its own swap, and the signature belongs to whoever shipped the artifact.
 * Nothing is installed that this run did not verify: `download` requires a sha256, fetches `https` only, verifies a signature with the config's pinned key alone, and records a receipt that `install` refuses to work without.
 * A signature is over file bytes, so a `.app` bundle has nothing to sign: an author ships a **zip**, `download` verifies the archive, extracts it, and records both the archive's digest and the extracted tree's, so `install` re-checks the half that was signed and the half that gets renamed.
 */

import { definePlugin } from "./define";
import {
	type CheckResult,
	errorOf,
	invalidArguments,
	notAppBundle,
	platformFailure,
	readString,
	type UpdaterFailure,
} from "./updater-args";
import { createLauncher, ownBundleFailure, ownBundleOf } from "./updater-bundle";
import { runCheck } from "./updater-check";
import { runDownload } from "./updater-download";
import { nodeUpdaterAdapter } from "./updater-node";
import {
	archiveChangedSinceDownload,
	changedSinceDownload,
	createReceipts,
	discardTemps,
	installInProgress,
	type InstallInProgressFailure,
	unverifiedArtifact,
} from "./updater-receipt";
import { runRelaunch } from "./updater-relaunch-command";
import { recoverInterruptedUpdate } from "./updater-swap";
import { sweepTempDirs } from "./updater-temp";
import type {
	BundleArgs,
	CheckArgs,
	DownloadArgs,
	DownloadResult,
	InstallArgs,
	InstallFailure,
	InstallResult,
	RelaunchResult,
	UpdaterAdapter,
	UpdaterOptions,
} from "./updater-types";

export * from "./updater-archive";
export * from "./updater-args";
export * from "./updater-manifest";
export * from "./updater-node";
export * from "./updater-signature";
export * from "./updater-temp";
export * from "./updater-types";

export function createUpdaterPlugin(
	adapter: UpdaterAdapter = nodeUpdaterAdapter(),
	options: UpdaterOptions = {},
	/** Where this process's executable sits: `relaunch` derives its own bundle from it. */
	execPath: string = process.execPath,
	/**
	 * The OS this app actually runs on. `install` and `relaunch` replace a `.app` and run `open -n`,
	 * so they refuse by name off macOS; separate from `execPath` so a test can prove both arms.
	 */
	platform: string = process.platform,
) {
	/** Every artifact this instance verified, so `install` can refuse anything else. */
	const receipts = createReceipts(adapter);
	/** `undefined` once the bundle starts; a refusal, a missing launcher or a throw is the answer. */
	const start = createLauncher(adapter, execPath);
	// A killed process never runs the receipt cleanup, so start by clearing what it left. Only this
	// plugin's own prefixed dirs, only ones already older than a day, so a live download is safe.
	void sweepTempDirs();
	// The same killed process may have stopped mid-rename. Settle that swap before any command
	// touches the bundle; `install` also awaits this, so recovery cannot race a fresh swap.
	const own = ownBundleOf(execPath);
	const recovered =
		own === undefined
			? Promise.resolve()
			: recoverInterruptedUpdate(own).catch(() => undefined);

	return definePlugin({
		name: "updater",
		commands: {
			config: async () => ({
				endpoint: options.endpoint,
				pubkey: options.pubkey,
				autoCheck: options.autoCheck === true,
				allowFileUrl: options.allowFileUrl === true,
				// Reported so a page can say *why* `check` refused: with no key and this false, it is
				// the config and not the network.
				allowUnsigned: options.allowUnsigned === true,
			}),
			check: async (args: CheckArgs): Promise<CheckResult> =>
				runCheck(adapter, options, args),
			download: (args: DownloadArgs): Promise<DownloadResult | UpdaterFailure> =>
				runDownload(adapter, options, receipts, args),
			install: async (
				args: InstallArgs,
			): Promise<
				InstallResult | InstallFailure | UpdaterFailure | InstallInProgressFailure
			> => {
				if (platform !== "darwin") return platformFailure("install", platform);
				const source = readString(args, "path");
				const appPath = readString(args, "appPath");
				if (source === undefined || appPath === undefined) {
					return invalidArguments("install", "needs { path, appPath }", args);
				}
				// Claim before the first await: two concurrent calls cannot both pass verification
				// and then both replace the bundle.
				const claim = receipts.claim(source);
				if (claim.kind === "missing") return unverifiedArtifact(source);
				if (claim.kind === "busy") return installInProgress(source, appPath);
				const receipt = claim.receipt;
				const backup = `${appPath}.old`;
				let settled = false;
				try {
					await recovered;
					if (!(await adapter.isAppBundle(appPath))) {
						return notAppBundle(appPath, "is not an existing .app directory");
					}
					// The receipt proves the bytes; this proves the destination, so an update can
					// only replace the bundle this process is running from.
					const elsewhere = await ownBundleFailure(appPath, execPath, "install");
					if (elsewhere !== undefined) return elsewhere;
					if (!(await adapter.isAppBundle(source))) {
						return notAppBundle(source, "is not an .app directory; extract it first");
					}
					// An extracted archive's receipt covers two digests: the zip that was signed and
					// the tree that gets renamed. The tree is the one compared here, because a
					// directory's digest can never equal the archive's, and both are re-checked so
					// neither half can change behind the other.
					if (receipt.archive !== undefined) {
						const archived = (await adapter.sha256(receipt.archive.path)).toLowerCase();
						if (archived !== receipt.archive.sha256) {
							return archiveChangedSinceDownload(
								receipt.archive.path,
								archived,
								receipt.archive.sha256,
							);
						}
					}
					const actual = (await adapter.sha256(source)).toLowerCase();
					if (actual !== receipt.sha256) {
						return changedSinceDownload(source, actual, receipt.sha256);
					}
					await adapter.replaceBundle(source, appPath, backup);
					settled = true;
					receipts.consume(source);
					await discardTemps(adapter, receipt.tempDirs);
					if (args.relaunch !== true) return { ok: true, appPath, backup };
					// The swap landed, but this process still holds the single-instance lock and
					// does not exit, so launching the new bundle here is swallowed by it and the
					// running code never changes. Report that honestly instead of `ok: true`.
					void start;
					return {
						ok: false,
						code: "relaunch-failed",
						message:
							"crust: updater.install: the update is installed but this process is " +
							"still running and keeps the single-instance lock, so the new bundle " +
							"is not running; quit this process, then launch the bundle",
						appPath,
						backup,
						installed: true,
					};
				} catch (error) {
					const failure = errorOf(error, "install-failed");
					if (failure.code === "rollback-failed") {
						// Nothing moved back: the only copy of the old app is the backup, and a
						// caller must not read this as "the rename never started".
						return {
							ok: false,
							...failure,
							appPath,
							backup,
							parkedAt: backup,
						};
					}
					return { ok: false, ...failure };
				} finally {
					if (!settled) receipts.release(source);
				}
			},
			relaunch: (args: BundleArgs): Promise<RelaunchResult | UpdaterFailure> =>
				runRelaunch(args, adapter, start, platform, execPath),
		},
	});
}

/** The default registration: the node adapter, so `updater` needs no platform instance. */
export const updaterPlugin = createUpdaterPlugin();
