/** Every config list of extra child variables accepts names and refuses always-removed secrets. */

import { describe, expect, test } from "bun:test";

import { ConfigError, validateConfig } from "@/config";

const base = {
	app: { id: "dev.crust.envpassthrough", name: "Env", version: "0.0.0" },
	windows: [{ label: "main" }],
};

function issue(config: unknown): { path?: string; expected?: string } {
	try {
		validateConfig(config);
		return {};
	} catch (error) {
		expect(error).toBeInstanceOf(ConfigError);
		return (error as ConfigError).issues[0] ?? {};
	}
}

describe("config envPassthrough", () => {
	test("shell, sidecar and pty accept a list of names; duplicates are not an error", () => {
		const names = ["HTTPS_PROXY", "GIT_SSH_COMMAND", "HTTPS_PROXY"];
		const config = validateConfig({
			...base,
			shell: { envPassthrough: names },
			sidecar: { envPassthrough: names },
			pty: { envPassthrough: names },
		});
		expect(config.shell?.envPassthrough).toEqual(names);
		expect(config.sidecar?.envPassthrough).toEqual(names);
		expect(config.pty?.envPassthrough).toEqual(names);
	});

	test("a secret name is a config error that names it", () => {
		const found = issue({
			...base,
			shell: { envPassthrough: ["CRUST_DEV_FILE"] },
		});
		expect(found.path).toBe("shell.envPassthrough[0]");
		expect(found.expected).toContain("CRUST_DEV_FILE");
		expect(
			issue({
				...base,
				sidecar: { envPassthrough: ["CRUST_BRIDGE_TOKEN"] },
			}).path,
		).toBe("sidecar.envPassthrough[0]");
		expect(
			issue({
				...base,
				pty: { envPassthrough: ["CRUST_CRASH_GUARD_TOKEN"] },
			}).path,
		).toBe("pty.envPassthrough[0]");
	});

	test("a non-name and a non-list are refused with the key path", () => {
		expect(issue({ ...base, shell: { envPassthrough: ["A=B"] } }).path).toBe(
			"shell.envPassthrough[0]",
		);
		expect(issue({ ...base, shell: { envPassthrough: "HTTPS_PROXY" } }).path).toBe(
			"shell.envPassthrough",
		);
	});
});
