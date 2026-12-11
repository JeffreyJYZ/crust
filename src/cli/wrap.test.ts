/**
 * `crust wrap`'s URL and name rules, and the scaffold's own template. The page read has its own
 * suite (`wrap-page.test.ts`) because it needs a local server; everything here is pure.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { nameRefusal, parseWrappedUrl, scaffoldName } from "./wrap-url";

const scratch: string[] = [];

afterEach(async () => {
	for (const dir of scratch.splice(0)) await rm(dir, { recursive: true, force: true });
});

describe("parseWrappedUrl", () => {
	test("http and https are accepted, path kept, origin reduced", () => {
		const parsed = parseWrappedUrl("https://example.com/news/2");
		expect(parsed.ok).toBe(true);
		if (!parsed.ok) return;
		expect(parsed.value.url).toBe("https://example.com/news/2");
		// The origin carries no path: a path there would authorise nothing.
		expect(parsed.value.origin).toBe("https://example.com");
		expect(parsed.value.host).toBe("example.com");
	});

	test("a bare host is read as https", () => {
		const parsed = parseWrappedUrl("news.ycombinator.com");
		expect(parsed.ok).toBe(true);
		if (!parsed.ok) return;
		expect(parsed.value.url).toBe("https://news.ycombinator.com/");
		expect(parsed.value.origin).toBe("https://news.ycombinator.com");
	});

	test("a port survives into the origin", () => {
		const parsed = parseWrappedUrl("http://localhost:5173/app");
		expect(parsed.ok).toBe(true);
		if (!parsed.ok) return;
		expect(parsed.value.origin).toBe("http://localhost:5173");
	});

	for (const url of ["ftp://example.com", "file:///etc/passwd", "javascript:alert(1)"]) {
		test(`${url} is refused naming both accepted schemes`, () => {
			const parsed = parseWrappedUrl(url);
			expect(parsed.ok).toBe(false);
			if (parsed.ok) return;
			expect(parsed.message).toContain("http: and https:");
		});
	}

	test("credentials are refused, because origin would discard them", () => {
		const parsed = parseWrappedUrl("https://user:pass@example.com");
		expect(parsed.ok).toBe(false);
		if (parsed.ok) return;
		expect(parsed.message).toContain("credentials");
	});

	test("an empty value asks for a URL", () => {
		const parsed = parseWrappedUrl("  ");
		expect(parsed.ok).toBe(false);
		if (parsed.ok) return;
		expect(parsed.message).toContain("https://example.com");
	});
});

describe("nameRefusal", () => {
	test("a bare name is accepted", () => {
		expect(nameRefusal("hn")).toBe(undefined);
	});

	for (const name of ["a/b", "a\\b", "..", ".", "a\u0000b"]) {
		test(`${JSON.stringify(name)} is refused rather than sanitised`, () => {
			expect(nameRefusal(name)).toBeDefined();
		});
	}

	test("the refusal names the separator and says it never sanitises", () => {
		const said = nameRefusal("a/b");
		expect(said).toContain("path separator");
		expect(said).toContain("never sanitises");
	});
});

describe("scaffoldName", () => {
	test("an explicit name wins, then the title, then the host", () => {
		expect(scaffoldName("hn", "Example", "example.com")).toBe("hn");
		expect(scaffoldName(undefined, "Example", "example.com")).toBe("Example");
		expect(scaffoldName(undefined, undefined, "example.com")).toBe("example.com");
		expect(scaffoldName("  ", "  ", "example.com")).toBe("example.com");
	});
});

describe("the wrap template", () => {
	const ROOT = join(import.meta.dir, "..", "..");

	test("its config names an origin, not a path, and derives its grants", async () => {
		const config = await Bun.file(join(ROOT, "templates/wrap/crust.config.ts")).text();
		// The origin token is substituted; the template must not carry a path in it. The tail token
		// is empty for every run but `--site`, which appends `spaFallback`.
		expect(config).toContain('browser: { origins: ["{{origin}}"]{{browser_tail}} }');
		// The action list is a token, not a hand-kept literal: `wrap-actions.test.ts`
		// proves the derived set covers every call the page makes.
		expect(config).toContain("{{capabilities}}");
		expect(config).toContain("{{grant_names}}");
	});

	test("the page files are scaffolded, without asserting their contents", async () => {
		// `templates/wrap/public/*` belongs to the tab strip lane. This asserts only that
		// the scaffold writes them, a fact about `writeTemplate`, not about what the page
		// does, so a rewrite there cannot redden this suite. `tabs.js` is the strip lane's.
		const { wrap } = await import("./wrap");
		const dir = await mkdtemp(join(tmpdir(), "crust-wrap-"));
		scratch.push(dir);
		expect(await wrap({ dir, url: "https://example.invalid", name: "hn" })).toBe(0);
		for (const page of ["index.html", "app.js", "style.css", "tabs.js"]) {
			const stat = await Bun.file(join(dir, "hn", "public", page)).stat();
			expect([page, stat.size > 0]).toEqual([page, true]);
		}
	});

	test("a scaffolded app has no token left and a config the real validator accepts", async () => {
		const { wrap } = await import("./wrap");
		const { validateConfig } = await import("@/config");
		const dir = await mkdtemp(join(tmpdir(), "crust-wrap-"));
		scratch.push(dir);
		// A bare host is enough: the page read is best-effort and offline-safe.
		expect(await wrap({ dir, url: "https://example.invalid", name: "hn" })).toBe(0);
		const written = await readFile(join(dir, "hn", "crust.config.ts"), "utf8");
		expect(written).not.toContain("{{");
		expect(written).toContain('origins: ["https://example.invalid"]');
		// No file may keep a token, the page files included: the CLI substitutes
		// `{{url_text}}` and `{{name_html}}` wherever they appear, so a token left
		// behind is a scaffold that ships a literal `{{…}}` to the user.
		for (const file of [
			"crust.config.ts",
			"package.json",
			"main.ts",
			"public/index.html",
			"public/app.js",
		]) {
			const text = await readFile(join(dir, "hn", file), "utf8");
			expect([file, text.includes("{{")]).toEqual([file, false]);
		}
		// The config is data once the type import and `satisfies` are erased, and the
		// real validator is what a launch runs, a config it refuses is a hand edit.
		const body = written
			.replace(/^\s*import[^;]*;\s*$/gm, "")
			.replace("export default", "return")
			.replace(/\s*satisfies\s+CrustConfig/, "");
		const config = validateConfig(new Function(body)());
		expect(config.browser?.origins).toEqual(["https://example.invalid"]);
		// The grants are the derived plugin set, so this reads the page rather than
		// restating a list: `browser`, `opener` and `window` today, whatever the page
		// calls after the strip lane's next rewrite.
		const granted = config.security?.grants?.main ?? [];
		const declared = new Set(
			(config.security?.capabilities ?? []).map((one) => one.name as string),
		);
		expect([...granted].sort()).toEqual([...declared].sort());
		expect(granted).toContain("browser");
	});
});
