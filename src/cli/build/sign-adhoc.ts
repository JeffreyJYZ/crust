/**
 * The ad-hoc signature `crust build` puts on a freshly assembled bundle on darwin.
 *
 * Split out of `build.ts`, which sat at the 200-line cap: signing is its own step and its own
 * failure reasons. codesign treats every file in `Contents/MacOS` as nested code, so a sidecar
 * copied there fails the bundle seal with "code object is not signed at all" unless it carries its
 * own signature first. The manifest is in `Contents/Resources` for the same reason.
 *
 * A throw here happens **after** `assembleApp` renamed the staged tree into place, so the
 * failure would otherwise leave an unsigned or partly signed `.app` that looks built and that
 * `crust package` would happily pack. Removing it is the only outcome that keeps "a build that
 * reports failure left nothing shippable".
 */

import { rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import type { CrustConfig } from "@/config";
import type { AssembledApp } from "@/packaging/app";
import { runOrThrow } from "@/packaging/exec";
import { signApp } from "@/packaging/sign";

/** Seams so the failure path is provable without `codesign` on the machine. */
export interface SignAdhocSeams {
	exec?: (argv: string[]) => Promise<unknown>;
	sign?: typeof signApp;
}

/** Sign the sidecars, then the bundle. `security.microphone` rides into the entitlement plist. */
export async function signAdhoc(
	assembled: AssembledApp,
	config: CrustConfig,
	seams: SignAdhocSeams = {},
): Promise<void> {
	const exec = seams.exec ?? runOrThrow;
	try {
		const sidecarDir = dirname(assembled.executablePath);
		for (const name of config.build?.sidecars ?? []) {
			const sidecar = resolve(sidecarDir, ...name.split(/[\\/]/));
			await exec(["codesign", "--force", "--sign", "-", "--timestamp=none", sidecar]);
		}
		await (seams.sign ?? signApp)({
			appPath: assembled.appPath,
			mode: "adhoc",
			microphone: config.security?.microphone !== undefined,
		});
	} catch (error) {
		// The bundle is already named `dist/<name>.app`; leaving it is an artefact a later
		// `crust package`/`doctor` reads as complete. Remove it, then report the original failure.
		await rm(assembled.appPath, { recursive: true, force: true }).catch(() => undefined);
		throw error;
	}
}
