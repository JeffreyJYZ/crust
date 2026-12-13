/**
 * `testing.scroll` against the fake page: each of its three modes, the refusals that name the key,
 * and the `not-found` a selector answers when nothing matches. The fake runs the plugin's real
 * script, so the positions here are the ones the shipped code computes, and every answer carries
 * `fake: true` so a suite never reads it as proof about a real page.
 */

import { describe, expect, test } from "bun:test";
import { createTestingPlugin, setTestingAdapter } from "./testing";
import { testPage } from "./testing-fixture";
import { pageScript } from "./testing-script";
import type { TestingAdapter } from "./testing-types";

/** Run one command and hand back both its answer and the source that was evaluated. */
async function withScript<T>(
	adapter: TestingAdapter,
	run: (plugin: ReturnType<typeof createTestingPlugin>) => Promise<T>,
): Promise<{ answer: T; source: string }> {
	let source = "";
	const recorder: TestingAdapter = {
		...adapter,
		async evaluate(label: string | undefined, text: string): Promise<unknown> {
			source = text;
			return adapter.evaluate(label, text);
		},
	};
	const answer = await run(createTestingPlugin(recorder));
	return { answer, source };
}

describe("testing.scroll", () => {
	test("`by` moves the window by the delta and answers the new position", async () => {
		const fake = testPage();
		const { answer, source } = await withScript(fake.adapter, (plugin) =>
			plugin.commands.scroll({ by: { x: 10, y: 120 } }),
		);
		expect(answer).toEqual({ ok: true, x: 10, y: 120, fake: true });
		expect(source).toContain("window.scrollBy(10, 120)");
	});

	test("`by` accepts one axis, and a negative delta scrolls back", async () => {
		const fake = testPage();
		const plugin = createTestingPlugin(fake.adapter);
		await plugin.commands.scroll({ by: { y: 300 } });
		const answer = await plugin.commands.scroll({ by: { y: -50 } });
		expect(answer).toEqual({ ok: true, x: 0, y: 250, fake: true });
	});

	test("`by` never reports a position past the start of the page", async () => {
		const fake = testPage();
		const answer = await createTestingPlugin(fake.adapter).commands.scroll({
			by: { y: -40 },
		});
		expect(answer).toEqual({ ok: true, x: 0, y: 0, fake: true });
	});

	test("`to: top` jumps to the start of the page", async () => {
		const fake = testPage();
		await createTestingPlugin(fake.adapter).commands.scroll({
			by: { y: 400 },
		});
		const { answer, source } = await withScript(fake.adapter, (plugin) =>
			plugin.commands.scroll({ to: "top" }),
		);
		expect(answer).toEqual({ ok: true, x: 0, y: 0, fake: true });
		expect(source).toContain("window.scrollTo(0, 0)");
	});

	test("`to: bottom` jumps to the document's own height", async () => {
		const fake = testPage();
		const { answer, source } = await withScript(fake.adapter, (plugin) =>
			plugin.commands.scroll({ to: "bottom" }),
		);
		expect(answer).toEqual({ ok: true, x: 0, y: 1000, fake: true });
		expect(source).toContain("scrollHeight");
	});

	test("`selector` scrolls the first match into view and answers where it landed", async () => {
		const fake = testPage();
		const { answer, source } = await withScript(fake.adapter, (plugin) =>
			plugin.commands.scroll({ selector: "#box" }),
		);
		expect(answer).toEqual({ ok: true, x: 0, y: 100, fake: true });
		expect(fake.box.scrolls).toBe(1);
		expect(source).toContain("document.querySelector");
	});

	test("`selector` that matches nothing is `not-found`, the same refusal `click` gives", async () => {
		const fake = testPage();
		const answer = await createTestingPlugin(fake.adapter).commands.scroll({
			selector: "#nope",
		});
		expect(answer).toEqual({
			ok: false,
			code: "not-found",
			message: "no element matches #nope",
			fake: true,
		});
	});

	test("the window is chosen by `label`, and an unknown one keeps its code", async () => {
		const fake = testPage();
		const answer = await createTestingPlugin(fake.adapter).commands.scroll({
			by: { y: 10 },
			label: "other",
		});
		expect(answer).toMatchObject({ ok: false, code: "unknown-window" });
	});

	test("no adapter answers `not-implemented` naming the WebKit call", async () => {
		// A real test run registers the darwin adapter, so "no adapter" has to be said explicitly.
		setTestingAdapter(undefined);
		const answer = await createTestingPlugin().commands.scroll({
			by: { y: 10 },
		});
		expect(answer).toMatchObject({ ok: false, code: "not-implemented" });
		expect("requires" in answer && answer.requires).toContain("evaluateJavaScript");
	});
});

describe("the scroll script", () => {
	test("carries no smooth behaviour, which would answer before the page moved", () => {
		const modes = [
			{ by: { y: 1 } },
			{ to: "bottom" },
			{ selector: "#go" },
			{ at: { x: 1, y: 2 }, deltaY: 1 },
		];
		for (const args of modes) {
			expect(pageScript("scroll", args)).not.toContain("smooth");
		}
	});

	test("reads the position back rather than echoing the request", () => {
		const modes = [
			{ by: { y: 1 } },
			{ to: "bottom" },
			{ selector: "#go" },
			{ at: { x: 1, y: 2 }, deltaY: 1 },
		];
		for (const args of modes) {
			const source = pageScript("scroll", args);
			expect(source).toContain("window.scrollX");
			expect(source).toContain("window.scrollY");
		}
	});
});
