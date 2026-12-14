/**
 * The env layer in the two policy setters: a validated `CRUST_TESTING_*` value downgrades a
 * test run to `never` activation / `own` Space, garbage is ignored rather than coerced, and
 * production (neither `CRUST_TEST` nor `NODE_ENV` set) ignores both vars entirely.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { isTestRun } from "@/test-run.ts";
import {
	resetActivationPolicy,
	resolveTestingActivation,
	setTestingActivation,
	TESTING_ACTIVATION_ENV_VAR,
	testingActivation,
} from "./activation-policy.ts";
import {
	resetSpacePolicy,
	resolveTestingSpace,
	requireSpaceSupport,
	setTestingSpace,
	TESTING_SPACE_ENV_VAR,
	testingSpace,
} from "./space-policy.ts";

type Env = Record<string, string | undefined>;

/** A test run by the registration gate alone. */
const TEST_ENV: Env = { CRUST_TEST: "1" };
/** The test commands' child env layer for activation: present and valid. */
const ENV_LAYER: Env = { ...TEST_ENV, [TESTING_ACTIVATION_ENV_VAR]: "never" };
/** Production: neither test-run marker set, env layer present anyway. */
const PROD_ENV: Env = {
	[TESTING_ACTIVATION_ENV_VAR]: "never",
	[TESTING_SPACE_ENV_VAR]: "own",
};

const savedEnv: Env = {
	CRUST_TEST: process.env.CRUST_TEST,
	NODE_ENV: process.env.NODE_ENV,
	[TESTING_ACTIVATION_ENV_VAR]: process.env[TESTING_ACTIVATION_ENV_VAR],
	[TESTING_SPACE_ENV_VAR]: process.env[TESTING_SPACE_ENV_VAR],
};

function restoreEnv(name: string): void {
	const value = savedEnv[name];
	if (value === undefined) delete process.env[name];
	else process.env[name] = value;
}

beforeEach(() => {
	resetActivationPolicy();
	resetSpacePolicy();
});

afterEach(() => {
	resetActivationPolicy();
	resetSpacePolicy();
	for (const name of Object.keys(savedEnv)) restoreEnv(name);
});

describe("env-layer activation defaults", () => {
	test("the env var names are the wire contract the supervisor sets", () => {
		expect(TESTING_ACTIVATION_ENV_VAR).toBe("CRUST_TESTING_ACTIVATION");
		expect(TESTING_SPACE_ENV_VAR).toBe("CRUST_TESTING_SPACE");
	});

	test("always stands: explicit config always survives the env layer", () => {
		setTestingActivation("always", ENV_LAYER);
		expect(testingActivation()).toBe("always");
		expect(resolveTestingActivation("always", "never", true)).toBe("always");
	});

	test("never stays never, under the env layer and without it", () => {
		setTestingActivation("never", ENV_LAYER);
		expect(testingActivation()).toBe("never");
		setTestingActivation("never", TEST_ENV);
		expect(testingActivation()).toBe("never");
	});

	test("inherit becomes never under the env", () => {
		setTestingActivation("inherit", ENV_LAYER);
		expect(testingActivation()).toBe("never");
	});

	test("on-demand becomes never under the env", () => {
		setTestingActivation("on-demand", ENV_LAYER);
		expect(testingActivation()).toBe("never");
	});

	test("absent env leaves on-demand: absent config defaults, inherit and on-demand stand", () => {
		setTestingActivation(undefined, TEST_ENV);
		expect(testingActivation()).toBe("on-demand");
		setTestingActivation("on-demand", TEST_ENV);
		expect(testingActivation()).toBe("on-demand");
		setTestingActivation("inherit", TEST_ENV);
		expect(testingActivation()).toBe("inherit");
	});

	test("any known vocabulary value counts as a present env layer and forces never", () => {
		for (const value of ["never", "on-demand", "inherit", "always"]) {
			expect(resolveTestingActivation(undefined, value, true)).toBe("never");
			expect(resolveTestingActivation("inherit", value, true)).toBe("never");
		}
	});

	test("garbage env values are ignored, not coerced", () => {
		for (const value of ["garbage", "", "NEVER", "true", "0"]) {
			setTestingActivation("inherit", { ...TEST_ENV, [TESTING_ACTIVATION_ENV_VAR]: value });
			expect(testingActivation()).toBe("inherit");
			setTestingActivation(undefined, { ...TEST_ENV, [TESTING_ACTIVATION_ENV_VAR]: value });
			expect(testingActivation()).toBe("on-demand");
		}
	});

	test("NODE_ENV=test alone is a test run for the env layer, as it is for isTestRun", () => {
		setTestingActivation("inherit", {
			NODE_ENV: "test",
			[TESTING_ACTIVATION_ENV_VAR]: "never",
		});
		expect(testingActivation()).toBe("never");
	});
});

describe("env-layer space defaults", () => {
	test("config own stands; absent config takes own from the env on darwin only", () => {
		expect(resolveTestingSpace("own", undefined, "darwin", true)).toBe("own");
		expect(resolveTestingSpace("own", undefined, "linux", true)).toBe("own");
		expect(resolveTestingSpace(undefined, "own", "darwin", true)).toBe("own");
		expect(resolveTestingSpace(undefined, "own", "linux", true)).toBeUndefined();
		expect(resolveTestingSpace(undefined, "own", "win32", true)).toBeUndefined();
	});

	test("an env own on linux cannot brick the launch: the setter ignores it there", () => {
		setTestingSpace(undefined, { ...TEST_ENV, [TESTING_SPACE_ENV_VAR]: "own" }, "linux");
		expect(testingSpace()).toBeUndefined();
		expect(() => requireSpaceSupport("linux")).not.toThrow();
		setTestingSpace("own", TEST_ENV, "linux");
		expect(testingSpace()).toBe("own");
		expect(() => requireSpaceSupport("linux")).toThrow();
	});

	test("garbage space env values fall through to the current Space", () => {
		for (const value of ["garbage", "", "OWN", "current", "true"]) {
			expect(resolveTestingSpace(undefined, value, "darwin", true)).toBeUndefined();
		}
		expect(resolveTestingSpace(undefined, undefined, "darwin", true)).toBeUndefined();
	});

	test("the space setter follows the host platform when none is given", () => {
		setTestingSpace(undefined, { ...TEST_ENV, [TESTING_SPACE_ENV_VAR]: "own" });
		expect(testingSpace()).toBe(process.platform === "darwin" ? "own" : undefined);
	});
});

describe("production ignores both env vars", () => {
	test("with neither marker set, config stands and absent stays on-demand", () => {
		expect(isTestRun(PROD_ENV)).toBe(false);
		setTestingActivation("inherit", PROD_ENV);
		expect(testingActivation()).toBe("inherit");
		setTestingActivation(undefined, PROD_ENV);
		expect(testingActivation()).toBe("on-demand");
		expect(resolveTestingActivation("on-demand", "never", false)).toBe("on-demand");
		setTestingSpace(undefined, PROD_ENV, "darwin");
		expect(testingSpace()).toBeUndefined();
		expect(resolveTestingSpace(undefined, "own", "darwin", false)).toBeUndefined();
	});

	test("clearing CRUST_TEST and NODE_ENV together in the real env restores production", () => {
		delete process.env.CRUST_TEST;
		delete process.env.NODE_ENV;
		process.env[TESTING_ACTIVATION_ENV_VAR] = "never";
		process.env[TESTING_SPACE_ENV_VAR] = "own";
		try {
			expect(isTestRun()).toBe(false);
			setTestingActivation("inherit");
			expect(testingActivation()).toBe("inherit");
			setTestingActivation(undefined);
			expect(testingActivation()).toBe("on-demand");
			setTestingSpace(undefined, process.env, "darwin");
			expect(testingSpace()).toBeUndefined();
		} finally {
			for (const name of Object.keys(savedEnv)) restoreEnv(name);
		}
	});
});
