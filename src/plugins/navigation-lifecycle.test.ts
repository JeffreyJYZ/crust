/**
 * `crust:navigation`'s listener lifecycle: a new document replaces an old listener, a recreated window
 * under the same label installs a fresh delegate, and close invalidates the install. Split from
 * `navigation-events.test.ts` for the line cap; the delivery-channel proofs stay there.
 */

import { describe, expect, test } from "bun:test";
import { createRunner } from "@/bridge/server/invoke.ts";
import type { CommandHandler } from "@/plugins/define.ts";
import { createNavigationPlugin } from "@/plugins/navigation.ts";
import { fakeNavigation } from "@/plugins/navigation-fake.ts";
import { invalidateNavigationInstance } from "@/plugins/navigation-listeners.ts";

describe("navigation listener lifecycle", () => {
	// A new document in one webview replaces the old listener. The earlier assertion that two tokens
	// produced two deliveries encoded the now-rejected behaviour: one delegate cannot serve two
	// documents, and the stale document kept receiving events after it navigated away.
	test("a new document in one webview replaces the old listener", async () => {
		const { adapter, fire } = fakeNavigation();
		const plugin = createNavigationPlugin(adapter);
		const handlers = new Map<string, CommandHandler>([
			["navigation.start", (args, ctx) => plugin.commands.start(args as never, ctx)],
			["navigation.stop", (args, ctx) => plugin.commands.stop(args as never, ctx)],
		]);
		const frames: string[] = [];
		const run = createRunner(handlers, {
			emit: (event: string) => void frames.push(event),
		});
		await run("navigation", "start", undefined, "main", "main", 0, "doc-A");
		await run("navigation", "start", undefined, "main", "main", 0, "doc-B");
		fire("did-finish");
		expect(frames).toHaveLength(1);
		await run("navigation", "stop", undefined, "main", "main", 0, "doc-A");
		fire("did-finish");
		expect(frames).toHaveLength(2);
	});

	test("a recreated window under the same label installs a fresh delegate", () => {
		const { adapter, calls } = fakeNavigation();
		let view = 41;
		const withIdentity = Object.assign(adapter, { identity: () => view });
		const plugin = createNavigationPlugin(withIdentity);
		const ctx = { emit: () => {}, pageId: "doc-A" };
		expect(plugin.commands.start(undefined, ctx)).toMatchObject({
			ok: true,
		});
		expect(calls.filter((call) => call === "start")).toHaveLength(1);
		view = 42; // close + recreate: same label, different webview
		expect(plugin.commands.start(undefined, ctx)).toMatchObject({
			ok: true,
		});
		expect(calls.filter((call) => call === "start")).toHaveLength(2);
	});

	test("close invalidates the install so the next document reinstalls", () => {
		const { adapter, calls } = fakeNavigation();
		const withIdentity = Object.assign(adapter, { identity: () => 41 });
		const plugin = createNavigationPlugin(withIdentity);
		expect(plugin.commands.start(undefined, { emit: () => {} })).toMatchObject({ ok: true });
		invalidateNavigationInstance(41);
		expect(plugin.commands.start(undefined, { emit: () => {} })).toMatchObject({ ok: true });
		expect(calls.filter((call) => call === "start")).toHaveLength(2);
	});
});
