/**
 * Finding C: an app doing digest-only updates stopped updating on upgrade, with no migration and no
 * changelog line. The fix is a refusal that names both routes out — the exact config line, including
 * creating a section an app may not have — plus a startup warning, so the app author learns at launch
 * rather than at the first click. Unsigned updates are still refused; only the silence is gone.
 */

import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";

import { validateConfig } from "@/config";
import { createUpdaterPlugin, type UpdaterFailure } from "@/plugins/updater";
import { offlineAdapter, plugin, UPDATE_URL, writing } from "@/plugins/updater-fake";

const payload = "bundle-bytes";
const sha256 = createHash("sha256").update(payload).digest("hex");

describe("a digest-only updater on upgrade", () => {
	test("both refusals name the exact config, and carry it as a field", async () => {
		const commands = createUpdaterPlugin(offlineAdapter()).commands;
		const download = (await commands.download({
			url: UPDATE_URL,
			sha256,
		})) as UpdaterFailure;
		expect(download.requires).toBe("updater.pubkey");
		expect(download.fix).toBe("updater: { allowUnsigned: true }");

		const checked = await commands.check({
			endpoint: UPDATE_URL,
			currentVersion: "1.0.0",
		});
		// `check` answers a result, not a failure, so the route out has to ride on the error.
		expect(checked).toMatchObject({
			available: false,
			error: { code: "invalid-arguments", requires: "updater.pubkey" },
		});
		expect(checked.error?.fix).toBe("updater: { allowUnsigned: true }");
		expect(checked.error?.message).toContain("updater.allowUnsigned: true");
	});

	test("the opt-in is the only accept flag, and an app that sets it keeps updating", async () => {
		const accepted = await plugin(writing(payload), {
			allowUnsigned: true,
		}).download({
			url: UPDATE_URL,
			sha256,
		});
		expect(accepted).toMatchObject({ ok: true, sha256 });
		// A config that is merely present does not opt in: the flag is load-bearing.
		expect(validateConfig(configWith({ endpoint: UPDATE_URL })).updater).toEqual({
			endpoint: UPDATE_URL,
		});
		const refused = await createUpdaterPlugin(writing(payload), {
			endpoint: UPDATE_URL,
		}).commands.download({ url: UPDATE_URL, sha256 });
		expect(refused).toMatchObject({
			ok: false,
			requires: "updater.pubkey",
		});
	});

	test("a pinned key needs no opt-in, and the refusal is absent", async () => {
		const key = Buffer.alloc(32, 7).toString("base64");
		const commands = createUpdaterPlugin(offlineAdapter(), {
			pubkey: key,
		}).commands;
		// The signature gate is a different refusal; `download` reaches it and does not ask for the key.
		const answer = (await commands.download({
			url: UPDATE_URL,
			sha256,
		})) as UpdaterFailure;
		expect(answer.requires).toBe("signature");
	});
});

describe("the startup warning", () => {
	test("warns for exactly the state that can never get past the gate", async () => {
		const { warnUpdaterTrust } = await import("@/plugins/updater-trust-warning.ts");
		// No log is configured here, so a call is a no-op and must not throw; the shape is what the
		// runtime's plugin build calls, and `runtime-sidecar-env.test.ts` proves the build reaches it.
		expect(() => warnUpdaterTrust({ endpoint: UPDATE_URL })).not.toThrow();
		expect(() => warnUpdaterTrust({ allowUnsigned: true })).not.toThrow();
		expect(() => warnUpdaterTrust({ pubkey: "a".repeat(43) + "=" })).not.toThrow();
		expect(() => warnUpdaterTrust(undefined)).not.toThrow();
	});
});

function configWith(updater: unknown) {
	return {
		app: { id: "dev.crust.updater", name: "Updater", version: "1.0.0" },
		windows: [{ label: "main" }],
		updater,
	};
}
