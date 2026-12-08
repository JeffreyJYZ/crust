import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { appArmEnv } from "./startup-budget-launch.ts";
import { PAGE } from "./startup-format.ts";

/**
 * The app fixture's contract with its launchers: one shared anchor page, and a
 * launch environment whose probe flags exist only in the spawning launcher.
 */
describe("the app fixture", () => {
	test("loads the same anchor page as the platform arm", async () => {
		const fixture = join(import.meta.dir, "fixtures/startup-app/public/index.html");
		expect(await Bun.file(fixture).text()).toBe(PAGE);
	});

	test("the shipped app arm launches under probe-only env flags", () => {
		expect(appArmEnv("/tmp/out.json", "label-1")).toEqual({
			CRUST_STARTUP_OUT: "/tmp/out.json",
			CRUST_STARTUP_LABEL: "label-1",
			CRUST_TEST: "1",
			CRUST_STARTUP_PROBE_OCCLUSION: "1",
		});
	});
});
