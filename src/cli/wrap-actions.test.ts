/**
 * The page and the grant must agree, and this is the only thing that keeps them so.
 *
 * A hand-written capability list was wrong once: the page called `browser.setBounds` and
 * the config granted five other browser actions, so the built app refused the call that
 * gives the surface its rectangle. It compiled and failed at runtime, which nothing else
 * here catches, so the list is derived from the page and this suite proves the derivation
 * covers every call, in both directions.
 *
 * The page files belong to the tab strip lane. Nothing here asserts what they contain, only
 * that whatever they call is granted, so a rewrite there cannot redden this suite, but a
 * rewrite that adds a call the config does not grant will.
 */

import { describe, expect, test } from "bun:test";
import { join } from "node:path";

import { compileCapabilities } from "@/bridge/server/capabilities";
import { validateConfig } from "@/config";
import { listAssets } from "./assets";
import { actionsIn, grantNames, renderCapabilities } from "./wrap-actions";

const ROOT = join(import.meta.dir, "..", "..");
const TEMPLATE = "templates/wrap";

/** The template's config as data: the type import and `satisfies` are erased before it is one. */
function configObject(source: string): unknown {
	const body = source
		.replace(/^\s*import[^;]*;\s*$/gm, "")
		.replace("export default", "return")
		.replace(/\s*satisfies\s+CrustConfig/, "");
	return new Function(body)();
}

/** The config with the scaffold tokens filled in, the way `crust wrap` writes it. */
async function renderedConfig(): Promise<Record<string, unknown>> {
	const assets = await listAssets(TEMPLATE);
	const actions = new Set<string>();
	for (const asset of assets) {
		if (!asset.relative.startsWith("public/") || !asset.relative.endsWith(".js")) continue;
		const source = Buffer.from(await asset.bytes()).toString("utf8");
		for (const action of actionsIn(source)) actions.add(action);
	}
	const source = Buffer.from(
		await assets.find((asset) => asset.relative === "crust.config.ts")!.bytes(),
	).toString("utf8");
	// Every token the template carries, filled the way `crust wrap` fills it. A token
	// left behind would be a scaffold that ships a literal `{{…}}` to the user.
	const filled = source
		.replaceAll("{{capabilities}}", renderCapabilities(actions))
		.replaceAll("{{grant_names}}", grantNames(actions))
		.replaceAll("{{origin}}", "https://example.com")
		.replaceAll("{{package}}", "hn")
		.replaceAll("{{name_text}}", "hn")
		.replaceAll("{{name_html}}", "hn")
		.replaceAll("{{icon_line}}", "")
		.replaceAll("{{browser_tail}}", "");
	expect(filled).not.toContain("{{");
	return configObject(filled) as Record<string, unknown>;
}

describe("the wrap template grants what its page calls", () => {
	test("every action the page invokes is granted to main", async () => {
		const assets = await listAssets(TEMPLATE);
		const calls = new Set<string>();
		for (const asset of assets) {
			if (!asset.relative.startsWith("public/") || !asset.relative.endsWith(".js")) continue;
			const source = Buffer.from(await asset.bytes()).toString("utf8");
			for (const action of actionsIn(source)) calls.add(action);
		}
		// A page that calls nothing would make this pass vacuously; the chrome page
		// always opens a surface, so an empty set is the defect, not a green.
		expect([...calls].length).toBeGreaterThan(0);

		const config = validateConfig(await renderedConfig());
		const compiled = compileCapabilities(config.security);
		expect(compiled.open).toBe(false);
		for (const action of calls) {
			expect([action, compiled.allows("main", action)]).toEqual([action, true]);
		}
	});

	test("the grant is exactly the page's calls, no more and no less", async () => {
		const assets = await listAssets(TEMPLATE);
		const calls = new Set<string>();
		for (const asset of assets) {
			if (!asset.relative.startsWith("public/") || !asset.relative.endsWith(".js")) continue;
			const source = Buffer.from(await asset.bytes()).toString("utf8");
			for (const action of actionsIn(source)) calls.add(action);
		}
		const config = validateConfig(await renderedConfig());
		const granted = (config.security?.capabilities ?? []).flatMap((one) => one.actions);
		expect([...granted].sort()).toEqual([...calls].sort());
	});

	test("an event subscription is not an action", async () => {
		// `crust.listen("browser:popup", …)` is the SSE stream, authenticated by the
		// document token; `bridge/server/events.ts` has no capability check. Turning it
		// into an action would grant a command that does not exist.
		const assets = await listAssets(TEMPLATE);
		const calls = new Set<string>();
		for (const asset of assets) {
			if (!asset.relative.startsWith("public/") || !asset.relative.endsWith(".js")) continue;
			const source = Buffer.from(await asset.bytes()).toString("utf8");
			for (const action of actionsIn(source)) calls.add(action);
		}
		expect([...calls].some((action) => action.includes("popup"))).toBe(false);
		// And the page really does subscribe, so this is not passing vacuously.
		const app = Buffer.from(
			await assets.find((asset) => asset.relative === "public/app.js")!.bytes(),
		).toString("utf8");
		expect(app).toContain('crust.listen("browser:popup"');
	});

	test("the strip's opener call is granted", async () => {
		// The banner's only control calls `opener.openUrl`; without the grant it is a
		// dead button in a shipped app, and nothing else here would notice.
		const config = validateConfig(await renderedConfig());
		const compiled = compileCapabilities(config.security);
		expect(["opener:openUrl", compiled.allows("main", "opener:openUrl")]).toEqual([
			"opener:openUrl",
			true,
		]);
	});

	test("a grant naming a capability that does not exist is refused", () => {
		// The validator's own rule, restated: the two halves come from one set so they
		// cannot disagree, and a hand edit that makes them disagree fails here.
		expect(() =>
			validateConfig({
				app: { id: "app.crust.hn", name: "hn", version: "0.1.0" },
				windows: [{ label: "main" }],
				security: {
					capabilities: [{ name: "browser", actions: ["browser:open"] }],
					grants: { main: ["browser", "window"] },
				},
			}),
		).toThrow(/window/);
	});

	test("renderCapabilities and grantNames agree on the plugin set", () => {
		const actions = ["browser:open", "browser:setBounds", "window:setTitle"];
		expect(grantNames(actions)).toBe('"browser", "window"');
		const rendered = renderCapabilities(actions);
		expect(rendered).toContain('"browser:setBounds"');
		expect(rendered).toContain('"window:setTitle"');
	});
});
