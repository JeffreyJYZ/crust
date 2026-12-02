/**
 * `crust:keychain` — a secret the operating system protects, not a file the app protects.
 * `stronghold` is the other half: an AES-256-GCM file under a password the app supplies, so a lost
 * password loses the data and a leaked password leaks it. A keychain entry is unlocked by the login
 * session, has no app-held password to lose, and appears in Keychain Access or Credential Manager
 * where a user can revoke it.
 *
 * **Never a shell.** Butter shells out to `security add-generic-password -w …`, which puts the secret
 * in the process list on every write; macOS answers `SecItemAdd`/`SecItemCopyMatching`/`SecItemDelete`
 * in-process, and Windows answers `CredWriteW`/`CredReadW`/`CredDeleteW`.
 *
 * **A missing credential is `{ found: false }`, not an error.** "You have not stored this" is a normal
 * answer, and a refusal that a caller must catch would make a first launch look broken.
 *
 * A platform with no adapter refuses by name rather than writing a plaintext file and calling it
 * secure. macOS, Windows and Linux (libsecret's synchronous API) each supply a real adapter.
 */

import { definePlugin, type NotImplemented, notImplemented, type PluginDefinition } from "./define";
import type {
	KeychainAdapter,
	KeychainDeleteResult,
	KeychainFailure,
	KeychainGetResult,
	KeychainKeyArgs,
	KeychainListResult,
	KeychainSetArgs,
	KeychainSetResult,
} from "./keychain-types";
import { badRequest, nameOf, reasonOf, REQUIRES, REQUIRES_LIST } from "./keychain-values.ts";

export * from "./keychain-types";

/** The commands in the order this plugin declares them. */
export const KEYCHAIN_COMMANDS = ["set", "get", "delete", "list"] as const;

/**
 * `platform` is injectable so a refusal can be pinned on any OS: the real caller uses the host, and a
 * test on macOS can still assert what Windows and Linux name without a CI matrix.
 */
export function createKeychainPlugin(
	adapter?: KeychainAdapter,
	platform: string = process.platform,
): PluginDefinition<
	"keychain",
	{
		set: (args?: KeychainSetArgs) => KeychainSetResult | KeychainFailure | NotImplemented;
		get: (args?: KeychainKeyArgs) => KeychainGetResult | KeychainFailure | NotImplemented;
		delete: (args?: KeychainKeyArgs) => KeychainDeleteResult | KeychainFailure | NotImplemented;
		list: (args?: {
			service?: string;
		}) => KeychainListResult | KeychainFailure | NotImplemented;
	}
> {
	const requires = REQUIRES[platform] ?? "an OS credential store";

	const missing = (command: string): NotImplemented =>
		notImplemented(
			`keychain.${command} needs ${requires}. This platform has no adapter for it: pass a ` +
				"KeychainAdapter to createKeychainPlugin when one is reachable.",
			requires,
		);

	/** Read the two names every command needs, or the refusal that says which one is wrong. */
	const keys = (
		command: string,
		args: KeychainKeyArgs | undefined,
	): { service: string; account: string } | KeychainFailure => {
		const service = nameOf(args?.service, "service");
		if (service === undefined) {
			return badRequest(`keychain.${command}: "service" must be a non-empty string`);
		}
		const account = nameOf(args?.account, "account");
		if (account === undefined) {
			return badRequest(`keychain.${command}: "account" must be a non-empty string`);
		}
		return { service, account };
	};

	return definePlugin({
		name: "keychain",
		commands: {
			set: (args?: KeychainSetArgs): KeychainSetResult | KeychainFailure | NotImplemented => {
				if (adapter === undefined) return missing("set");
				const names = keys("set", args);
				if ("ok" in names) return names;
				// Empty is a real secret; a NUL is not — libsecret's C string would store only its
				// prefix on Linux, so every platform refuses it rather than returning a different secret.
				if (typeof args?.secret !== "string")
					return badRequest('keychain.set: "secret" must be a string');
				if (args.secret.includes("\0"))
					return badRequest('keychain.set: "secret" may not contain a NUL');
				try {
					adapter.set(names.service, names.account, args.secret);
					return { ok: true, stored: true };
				} catch (error) {
					return {
						ok: false,
						code: "handler-error",
						message: reasonOf(error),
					};
				}
			},

			get: (args?: KeychainKeyArgs): KeychainGetResult | KeychainFailure | NotImplemented => {
				if (adapter === undefined) return missing("get");
				const names = keys("get", args);
				if ("ok" in names) return names;
				try {
					const secret = adapter.get(names.service, names.account);
					return secret === null
						? { ok: true, found: false }
						: { ok: true, found: true, secret };
				} catch (error) {
					return {
						ok: false,
						code: "handler-error",
						message: reasonOf(error),
					};
				}
			},

			delete: (
				args?: KeychainKeyArgs,
			): KeychainDeleteResult | KeychainFailure | NotImplemented => {
				if (adapter === undefined) return missing("delete");
				const names = keys("delete", args);
				if ("ok" in names) return names;
				try {
					return {
						ok: true,
						deleted: adapter.delete(names.service, names.account),
					};
				} catch (error) {
					return {
						ok: false,
						code: "handler-error",
						message: reasonOf(error),
					};
				}
			},

			list: (args?: {
				service?: string;
			}): KeychainListResult | KeychainFailure | NotImplemented => {
				if (adapter === undefined) return missing("list");
				const service = nameOf(args?.service, "service");
				if (service === undefined) {
					return badRequest('keychain.list: "service" must be a non-empty string');
				}
				// A platform half without `list` says so: an empty array would read as
				// "nothing is stored", which is the one answer a credential store must never
				// invent. Windows now binds `CredEnumerateW` and supplies list; only Linux's
				// secret_service_search_sync remains unbound, so that is the one live refusal.
				if (typeof adapter.list !== "function") {
					const needs = REQUIRES_LIST[platform] ?? "a credential enumeration API";
					return notImplemented(
						`keychain.list needs ${needs}, which this platform half does not bind. ` +
							"get, set and delete work; enumerate from the app's own index instead.",
						needs,
					);
				}
				try {
					return { ok: true, accounts: adapter.list(service) };
				} catch (error) {
					return {
						ok: false,
						code: "handler-error",
						message: reasonOf(error),
					};
				}
			},
		},
	});
}

/** The default registration: honest about the missing platform half, naming that platform's own API. */
export const keychainPlugin = createKeychainPlugin();
