import type { Validator } from "./validator.ts";

export const UPDATER_KEYS = [
	"endpoint",
	"pubkey",
	"autoCheck",
	"allowFileUrl",
	"allowUnsigned",
] as const;

/** Base64 of 32 raw bytes: 43 characters, or 44 with the one padding byte. */
const BASE64_32 = /^[A-Za-z0-9+/]{43}=?$/;

/**
 * The `pubkey` is checked by shape here and by length in the regex, because a 31-byte key would
 * import as a key of the wrong size and fail every signature at run time instead of at startup.
 */
export function validateUpdater(v: Validator, value: unknown): void {
	if (value === undefined) return;
	const updater = v.object("updater", value);
	if (!updater) return;
	v.only(updater, "updater", UPDATER_KEYS);
	v.string(updater, "endpoint", "updater", false);

	const pubkey = updater.pubkey;
	if (pubkey !== undefined && (typeof pubkey !== "string" || !BASE64_32.test(pubkey))) {
		v.fail("updater.pubkey", "base64 of 32 raw bytes", pubkey);
	} else if (
		typeof pubkey === "string" &&
		Buffer.from(pubkey, "base64").toString("base64") !== pubkey
	) {
		// A dropped `=` makes the same 32 bytes import as a different key: every genuine
		// signature would then fail as `signature-mismatch` and blame the update server.
		v.fail("updater.pubkey", "canonical base64 of 32 raw bytes, including padding", pubkey);
	}

	const autoCheck = updater.autoCheck;
	if (autoCheck !== undefined && typeof autoCheck !== "boolean") {
		v.fail("updater.autoCheck", "a boolean", autoCheck);
	}

	const allowFileUrl = updater.allowFileUrl;
	if (allowFileUrl !== undefined && typeof allowFileUrl !== "boolean") {
		v.fail("updater.allowFileUrl", "a boolean", allowFileUrl);
	}

	// A digest is not a publisher: this opt-in is the only way an app with no pinned key can
	// download at all, so a misspelled value must fail at startup rather than silently lock updates.
	const allowUnsigned = updater.allowUnsigned;
	if (allowUnsigned !== undefined && typeof allowUnsigned !== "boolean") {
		v.fail("updater.allowUnsigned", "a boolean", allowUnsigned);
	}
}
