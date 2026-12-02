/**
 * `crust:updater.check`: fetch a manifest and say whether it is newer. A manifest is data from the
 * endpoint, so it is refused as a whole when this app has no trust root and has not opted into
 * unsigned updates; a bare digest would let the endpoint authenticate itself.
 */

import {
	badCheck,
	type CheckResult,
	checkFailure,
	errorOf,
	isNewer,
	readString,
} from "./updater-args";
import { parseManifest } from "./updater-manifest";
import { requiresPublisherKey, samePubkey } from "./updater-signature";
import type { CheckArgs, UpdaterAdapter, UpdaterOptions } from "./updater-types";
import { fetchUrlFailure } from "./updater-url";

export async function runCheck(
	adapter: UpdaterAdapter,
	options: UpdaterOptions,
	args: CheckArgs,
): Promise<CheckResult> {
	const endpoint = readString(args, "endpoint") ?? options.endpoint;
	const currentVersion = readString(args, "currentVersion");
	if (endpoint === undefined || currentVersion === undefined) {
		return badCheck("check", "needs { endpoint, currentVersion }", args);
	}
	const trust = requiresPublisherKey(options, args);
	if (trust !== undefined) {
		return checkFailure(trust.code, trust.message, {
			requires: trust.requires,
			fix: trust.fix,
		});
	}
	// check fetches a page-supplied endpoint too, so it obeys the same scheme policy as
	// download: https only, and file only when the app opted in with updater.allowFileUrl.
	const refused = fetchUrlFailure(
		endpoint,
		{ allowFile: options.allowFileUrl === true },
		"check",
	);
	if (refused !== undefined) return checkFailure(refused.code, refused.message);
	let payload: unknown;
	try {
		payload = await adapter.fetchJson(endpoint);
	} catch (error) {
		const { code, message } = errorOf(error, "check-failed");
		return checkFailure(code, message);
	}
	const parsed = parseManifest(payload);
	if (!parsed.ok) {
		return checkFailure("bad-manifest", `crust: updater.check: ${parsed.reason}`);
	}
	const { version, url, notes, sha256, signature, pubkey } = parsed.manifest;
	const pinned = options.pubkey;
	if (pubkey !== undefined && pinned !== undefined && !samePubkey(pubkey, pinned)) {
		return checkFailure(
			"bad-manifest",
			"crust: updater.check: the manifest's pubkey is not this app's",
		);
	}
	if (!isNewer(version, currentVersion)) return { available: false, version };
	return { available: true, version, url, notes, sha256, signature, pubkey };
}
