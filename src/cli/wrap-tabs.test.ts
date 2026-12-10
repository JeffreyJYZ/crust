/**
 * The chrome page's two no-DOM decisions, exercised without a browser: the tab model (labels,
 * activation, close) and what a refused `browser:popup` shows.
 *
 * The subject is `templates/wrap/public/tabs.js`, the file the scaffold copies verbatim, so
 * this also proves the template loads as a plain script and publishes `globalThis.crustTabs`.
 */
import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";

const FILE = new URL("../../templates/wrap/public/tabs.js", import.meta.url);

interface Tab {
	label: string;
	url: string;
	title: string;
}

interface Model {
	open(options?: { url?: string; title?: string }): Tab;
	activate(label: string): { ok: boolean; from: string | null; to: string | null };
	close(label: string): {
		ok: boolean;
		closed: Tab | undefined;
		from: string | null;
		active: string | null;
	};
	get(label: string): Tab | undefined;
	list(): Tab[];
	has(label: string): boolean;
	active(): string | null;
	setState(label: string, patch: { url?: string; title?: string }): Tab | undefined;
}
interface PopupDecision {
	show: boolean;
	url?: string;
	host?: string;
	text?: string;
}

interface Library {
	create(): Model;
	decidePopup(event: unknown): PopupDecision;
	insetsFor(height: number): { top: number; right: number; bottom: number; left: number };
	messageOf(answer: unknown, fallback: string): string;
	rows(model: Model): Array<{ label: string; title: string; active: boolean }>;
	actionFor(event: unknown): { kind: string; index?: number } | null;
}

let cached: Library | undefined;

async function library(): Promise<Library> {
	if (cached) return cached;
	await import(FILE.href);
	const found = (globalThis as { crustTabs?: Library }).crustTabs;
	if (found === undefined) throw new Error("tabs.js published no globalThis.crustTabs");
	cached = found;
	return found;
}

describe("tab model", () => {
	test("labels are tab-1, tab-2, … and a closed label is never handed out again", async () => {
		const tabs = (await library()).create();
		const first = tabs.open({ url: "https://one.test/" });
		const second = tabs.open({ url: "https://two.test/" });
		expect(first.label).toBe("tab-1");
		expect(second.label).toBe("tab-2");

		tabs.close(first.label);
		const third = tabs.open({ url: "https://three.test/" });
		expect(third.label).toBe("tab-3");
		expect(tabs.has(first.label)).toBe(false);
		expect(tabs.list().map((tab) => tab.label)).toEqual(["tab-2", "tab-3"]);
	});
	test("a new tab becomes active and an unknown label changes nothing", async () => {
		const tabs = (await library()).create();
		expect(tabs.active()).toBeNull();
		const first = tabs.open({});
		expect(tabs.active()).toBe(first.label);
		const second = tabs.open({});
		expect(tabs.active()).toBe(second.label);

		const moved = tabs.activate(first.label);
		expect(moved).toEqual({ ok: true, from: second.label, to: first.label });
		expect(tabs.activate("tab-99")).toEqual({ ok: false, from: first.label, to: first.label });
		expect(tabs.active()).toBe(first.label);
	});

	test("closing the active tab activates its right neighbour, then its left", async () => {
		const tabs = (await library()).create();
		const a = tabs.open({});
		const b = tabs.open({});
		const c = tabs.open({});
		tabs.activate(b.label);

		// b closes; c is its right neighbour.
		const right = tabs.close(b.label);
		expect(right).toEqual({ ok: true, closed: b, from: b.label, active: c.label });

		// c closes with only a left; a becomes active.
		const left = tabs.close(c.label);
		expect(left.active).toBe(a.label);

		// The last close leaves the chrome with no surface rather than an empty label.
		const last = tabs.close(a.label);
		expect(last.active).toBeNull();
		expect(tabs.active()).toBeNull();
	});

	test("closing an inactive tab leaves the active one alone", async () => {
		const tabs = (await library()).create();
		const a = tabs.open({});
		const b = tabs.open({});
		const closed = tabs.close(a.label);
		expect(closed.active).toBe(b.label);
		expect(tabs.active()).toBe(b.label);
		expect(tabs.close("tab-77")).toMatchObject({ ok: false });
	});

	test("setState merges a read and ignores a label that is gone", async () => {
		const tabs = (await library()).create();
		const tab = tabs.open({});
		tabs.setState(tab.label, { url: "https://one.test/a", title: "One" });
		expect(tabs.get(tab.label)).toMatchObject({ url: "https://one.test/a", title: "One" });
		// An empty title is not a title; the strip keeps the previous one.
		tabs.setState(tab.label, { title: "" });
		expect(tabs.get(tab.label)?.title).toBe("One");
		tabs.close(tab.label);
		expect(tabs.setState(tab.label, { title: "late" })).toBeUndefined();
	});
});

describe("refused popup decision", () => {
	test("a refused target is named by host and path, with the URL exactly as carried", async () => {
		const lib = await library();
		expect(lib.decidePopup({ handedToOpener: true, url: "https://news.test/x" })).toEqual({
			show: false,
		});
		const decision = lib.decidePopup({
			handedToOpener: false,
			url: "https://news.test/story/1?x=1",
		});
		expect(decision.show).toBe(true);
		expect(decision.url).toBe("https://news.test/story/1?x=1");
		expect(decision.host).toBe("news.test");
		expect(decision.text).toBe("news.test/story/1?x=1");
		// A non-http scheme falls back to the scheme; a non-URL or no URL shows nothing.
		expect(
			lib.decidePopup({ handedToOpener: false, url: "mailto:hi@news.test" }),
		).toMatchObject({
			show: true,
			host: "mailto:",
		});
		expect(lib.decidePopup({ handedToOpener: false, url: "not a url" })).toEqual({
			show: false,
		});
		expect(lib.decidePopup({ handedToOpener: false })).toEqual({ show: false });
		expect(lib.decidePopup(null)).toEqual({ show: false });
	});
});

describe("the page's other no-DOM decisions", () => {
	test("rows carry the active flag the strip draws", async () => {
		const lib = await library();
		const model = lib.create();
		model.open({ title: "One" });
		model.open({ title: "" });
		expect(lib.rows(model)).toEqual([
			{ label: "tab-1", title: "One", active: false },
			{ label: "tab-2", title: "New tab", active: true },
		]);
	});

	test("keyboard intent needs a modifier and maps 1..9 to a tab index", async () => {
		const lib = await library();
		expect(lib.actionFor({ key: "t" })).toBeNull();
		expect(lib.actionFor({ metaKey: true, key: "T" })).toEqual({ kind: "new" });
		expect(lib.actionFor({ ctrlKey: true, key: "w" })).toEqual({ kind: "close" });
		expect(lib.actionFor({ metaKey: true, key: "l" })).toEqual({ kind: "focus" });
		expect(lib.actionFor({ metaKey: true, key: "9" })).toEqual({ kind: "select", index: 8 });
		expect(lib.actionFor({ metaKey: true, key: "0" })).toBeNull();
	});
});
describe("the templates stay plain scripts", () => {
	test("all four parse, none uses modules, and tabs.js holds no DOM", async () => {
		for (const name of ["tabs.js", "chrome.js", "layout.js", "app.js"]) {
			const source = await readFile(
				new URL(`../../templates/wrap/public/${name}`, import.meta.url),
				"utf8",
			);
			const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
			expect(() => new Bun.Transpiler({ loader: "js" }).transformSync(source)).not.toThrow();
			expect(/^\s*(import|export)\s/m.test(code)).toBe(false);
			if (name === "tabs.js") expect(/\bdocument\b/.test(code)).toBe(false);
		}
	});
});
