/**
 * The rule set is bounded twice: by the number of entries the synchronous per-request scan walks,
 * and by the aggregate text it retains. Both boundaries are tested from each side; a refused set
 * leaves the rules already in force untouched.
 */

import { describe, expect, test } from "bun:test";

import { fakeNetwork, ok, recorder } from "@/plugins/network-fake.ts";
import {
	createNetworkPlugin,
	NETWORK_RULE_BYTES_LIMIT,
	NETWORK_RULE_LIMIT,
} from "@/plugins/network.ts";

const blocked = (pattern: string) => ({ pattern, action: "block" as const });

describe("network.setRules bounds", () => {
	test("the rule count accepts exactly the limit and refuses one more by name", async () => {
		const { adapter } = fakeNetwork();
		const plugin = createNetworkPlugin(adapter);
		const { ctx } = recorder();
		const atLimit = Array.from({ length: NETWORK_RULE_LIMIT }, (_, index) =>
			blocked(`crust-net://host/${index}`),
		);
		expect(ok(await plugin.commands.setRules({ rules: atLimit }, ctx)).rules).toEqual(atLimit);

		const over = [...atLimit, blocked("crust-net://host/extra")];
		const refused = await plugin.commands.setRules({ rules: over }, ctx).then(
			() => undefined,
			(error: { code?: string; message?: string }) => error,
		);
		expect(refused?.code).toBe("bad-request");
		expect(refused?.message).toContain(String(NETWORK_RULE_LIMIT));
		expect(ok(await plugin.commands.rules({}, ctx)).rules).toEqual(atLimit);
	});

	test("aggregate rule bytes accept exactly the limit and refuse one more by name", async () => {
		const { adapter } = fakeNetwork();
		const plugin = createNetworkPlugin(adapter);
		const { ctx } = recorder();
		// Eight rules of one pattern byte plus a body of `NETWORK_RULE_BYTES_LIMIT / 8 - 1`
		// bytes land exactly on the aggregate budget without hitting the per-body limit.
		const body = "x".repeat(NETWORK_RULE_BYTES_LIMIT / 8 - 1);
		const atLimit = Array.from({ length: 8 }, () => ({
			pattern: "x",
			action: "allow" as const,
			body,
		}));
		expect(ok(await plugin.commands.setRules({ rules: atLimit }, ctx)).rules).toEqual(atLimit);

		const over = [...atLimit.slice(0, 7), { ...atLimit[7]!, body: `${body}x` }];
		const refused = await plugin.commands.setRules({ rules: over }, ctx).then(
			() => undefined,
			(error: { code?: string; message?: string }) => error,
		);
		expect(refused?.code).toBe("bad-request");
		expect(refused?.message).toContain(String(NETWORK_RULE_BYTES_LIMIT));
		expect(ok(await plugin.commands.rules({}, ctx)).rules).toEqual(atLimit);
	});
});
