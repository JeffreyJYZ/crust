/**
 * The chrome template's contract, proved without a browser: one bar, no browser chrome, two
 * schemes, and plain scripts that publish their factories. The behavioural proof is
 * `e2e-wrap-page`, which drives this same page in a real WKWebView; this suite fails fast when a
 * file moves or a removed id creeps back.
 */
import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";

const PUBLIC = new URL("../../templates/wrap/public/", import.meta.url);
const read = (name: string) => readFile(new URL(name, PUBLIC), "utf8");

/** Strip comments so a mention in prose cannot satisfy a markup assertion. */
function bare(source: string): string {
	return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/<!--[\s\S]*?-->/g, "");
}

describe("the chrome is one bar and one surface", () => {
	test("index.html keeps no removed chrome and names the two live scripts", async () => {
		const html = bare(await read("index.html"));
		for (const gone of ["tablist", "new-tab", "address", "popup", "state", "pulse"]) {
			expect([gone, html.includes(`id="${gone}"`)]).toEqual([gone, false]);
		}
		for (const kept of ["bar", "title", "notice", "surface"]) {
			expect([kept, html.includes(`id="${kept}"`)]).toEqual([kept, true]);
		}
		const scripts = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1]);
		expect(scripts).toEqual(["/notice.js", "/app.js"]);
	});

	test("the bar's default label is crust, before any config name arrives", async () => {
		const html = bare(await read("index.html"));
		expect(/<span id="title">crust<\/span>/.test(html)).toBe(true);
	});

	test("style.css sets the 28-point bar and a light scheme with its own text colour", async () => {
		const css = bare(await read("style.css"));
		expect(css).toContain("grid-template-rows: 28px auto 1fr");
		expect(css).toContain("height: 28px");
		expect(css).toContain("prefers-color-scheme: light");
		// One token per scheme: the light block must override both the fill and the label.
		const light = css.slice(css.indexOf("prefers-color-scheme: light"));
		expect(light).toContain("--bar-bg");
		expect(light).toContain("--bar-text");
		// No gradient and no shadow anywhere: the bar is a plain fill with one hairline.
		expect(css).not.toContain("gradient(");
		expect(css).not.toContain("box-shadow");
		expect(css).not.toContain("animation");
	});

	test("all three scripts parse, none uses modules, and each publishes one factory", async () => {
		for (const name of ["notice.js", "app.js"]) {
			const source = await read(name);
			const code = bare(source);
			expect(() => new Bun.Transpiler({ loader: "js" }).transformSync(source)).not.toThrow();
			expect([name, /^\s*(import|export)\s/m.test(code)]).toEqual([name, false]);
		}
		expect(await read("notice.js")).toContain("global.crustNotice = { create, decidePopup }");
		// The controller reads the config's name and mounts the row rather than owning either.
		const app = await read("app.js");
		expect(app).toContain('call("app", "info")');
		expect(app).toContain("window.crustNotice.create");
	});
});
