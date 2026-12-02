/**
 * The `crust:power` assertion pair, proven with a counter-holding fake: a prevent then an allow leaves
 * nothing held, a second prevent reuses the id rather than leaking the first, and every refusal is
 * typed. Split from `power.test.ts` for the line cap.
 */

import { describe, expect, test } from "bun:test";
import { createPowerPlugin } from "@/plugins/power.ts";
import { fake, thrown } from "./power-fake-suite.ts";

describe("sleepPrevent and sleepAllow", () => {
	test("sleepPrevent then sleepAllow leaves no assertion held", async () => {
		const { adapter, calls, held } = fake();
		const plugin = createPowerPlugin(adapter);
		expect(
			await plugin.commands.sleepPrevent({
				reason: "crust: a long export",
			}),
		).toEqual({
			ok: true,
			id: 1,
		});
		expect(held()).toBe(1);
		expect(await plugin.commands.sleepAllow()).toEqual({
			ok: true,
			released: true,
		});
		expect(held()).toBe(0);
		expect(calls).toEqual(["prevent:crust: a long export", "allow"]);
		// A second release says so, rather than pretending to release a second time.
		expect(await plugin.commands.sleepAllow()).toEqual({
			ok: true,
			released: false,
		});
	});

	test("a second sleepPrevent reuses the held assertion instead of leaking the first id", async () => {
		const { adapter, calls, held } = fake();
		const plugin = createPowerPlugin(adapter);
		const first = await plugin.commands.sleepPrevent({ reason: "one" });
		const second = await plugin.commands.sleepPrevent({ reason: "two" });
		expect(second).toEqual(first);
		// Only one native assertion exists: the shim's single id was never overwritten.
		expect(held()).toBe(1);
		expect(calls).toEqual(["prevent:one"]);
		expect(await plugin.commands.sleepAllow()).toEqual({
			ok: true,
			released: true,
		});
		expect(held()).toBe(0);
		expect(calls).toEqual(["prevent:one", "allow"]);
	});

	test("an empty reason is bad-request before any assertion is attempted", async () => {
		const { adapter, calls } = fake();
		const error = await thrown(() =>
			createPowerPlugin(adapter).commands.sleepPrevent({ reason: "" }),
		);
		expect((error as { code?: string }).code).toBe("bad-request");
		expect(calls).toEqual([]);
	});

	test("a refused assertion is a typed failure carrying the C reason", async () => {
		const { adapter } = fake({
			preventSleep: () => ({
				ok: false,
				id: 0,
				reason: "IOPMAssertionCreateWithName refused",
			}),
		});
		expect(
			await createPowerPlugin(adapter).commands.sleepPrevent({
				reason: "x",
			}),
		).toEqual({
			ok: false,
			code: "handler-error",
			message: "IOPMAssertionCreateWithName refused",
		});
	});
});
