/**
 * T1/T2 — a browser event's URL must be the one the decision saw.
 *
 * The Windows shim kept one `g_popup`/`g_nav_url` for the whole process, wrote it before the sink call
 * and read it after the page's decision. A second surface's event in that window made the origin check
 * run against the wrong URL, and an over-long URL was cut by the consumer's clamp, so a truncated
 * prefix could match a different host — a truncation that changes a security decision.
 *
 * The real C is compiled against a fake vtable: `NewWindowRequested` is driven for two surfaces and
 * the readback is asked for each by handle. Nothing is launched and no WebView2 exists.
 */

import { cc, FFIType } from "bun:ffi";
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SHIM_STUB } from "./browser-url-shim.ts";
import { readShimPart } from "./shim-source.ts";

const PROBE = `
static int sink_kind;
static int sink_calls;
static int sink_web;

/* The sink records the event and refuses nothing: the URL is read after this returns. */
static int probe_sink(int kind, int count, void *web) {
	(void)count;
	sink_kind = kind;
	sink_calls++;
	sink_web = (int)(long)web;
	return 1;
}

static void fill(const char *url) {
	int i = 0;
	while (url[i] && i < 4000) { g_text[i] = (unsigned short)url[i]; i++; }
	g_text[i] = 0;
}

/* Two popups from two surfaces; each readback must answer its own surface's URL. */
int probe_two_popups(void) {
	char a[256];
	char b[256];
	char small[8];
	int got_a;
	int got_b;
	int got_small;
	args_vtbl[SHIM_SLOT_NEWWINDOW_GET_URI] = (void *)get_uri;
	args_vtbl[SHIM_SLOT_NEWWINDOW_PUT_HANDLED] = (void *)put_handled;
	fake_args[0] = args_vtbl;
	shim_browser_set_sink((void *)probe_sink);
	sink_calls = 0;
	fill("https://first.example/path");
	shim_record_popup(fake_args, (void *)0x5000, 0);
	fill("https://second.example/path");
	shim_record_popup(fake_args, (void *)0x5001, 1);
	if (sink_calls != 2 || sink_kind != 0) return -1;
	got_a = shim_browser_popup_url(0, a, sizeof a);
	got_b = shim_browser_popup_url(1, b, sizeof b);
	if (got_a != stub_len("https://first.example/path")) return -2;
	if (got_b != stub_len("https://second.example/path")) return -3;
	if (!stub_same(a, "https://first.example/path")) return -4;
	if (!stub_same(b, "https://second.example/path")) return -5;
	/* Reading the first surface again still answers the first: no shared slot. */
	if (shim_browser_popup_url(0, a, sizeof a) != stub_len("https://first.example/path")) return -6;
	if (!stub_same(a, "https://first.example/path")) return -7;
	/* A URL that cannot be STORED is refused, never cut into a prefix that names another host. */
	{
		char long_url[3000];
		int i;
		for (i = 0; i < 2900; i++) long_url[i] = (char)('a' + (i % 26));
		long_url[2900] = 0;
		fill(long_url);
		shim_record_popup(fake_args, (void *)0x5002, 2);
		got_small = shim_browser_popup_url(2, small, sizeof small);
		if (got_small != -1) return -8;
		if (small[0] != 0) return -9;
	}
	/* A short caller buffer is told the full length, so the caller can refuse it rather than clamp. */
	if (shim_browser_popup_url(0, small, sizeof small) != stub_len("https://first.example/path")) return -10;
	if (small[0] != 0) return -11;
	return 100;
}

/* The navigation half has its own slots, so a popup read cannot answer a navigation. */
int probe_nav_slot(void) {
	char nav[256];
	char pop[256];
	args_vtbl[SHIM_SLOT_NEWWINDOW_GET_URI] = (void *)get_uri;
	args_vtbl[SHIM_SLOT_NEWWINDOW_PUT_HANDLED] = (void *)put_handled;
	args_vtbl[SHIM_SLOT_NAV_ARGS_PUT_CANCEL] = (void *)put_cancel;
	fake_args[0] = args_vtbl;
	shim_browser_set_sink((void *)probe_sink);
	fill("https://nav.example/");
	shim_nav_commit(fake_args, (void *)0x6000, 3);
	fill("https://pop.example/");
	shim_record_popup(fake_args, (void *)0x6000, 3);
	if (shim_browser_nav_url(3, nav, sizeof nav) != stub_len("https://nav.example/")) return -1;
	if (!stub_same(nav, "https://nav.example/")) return -2;
	if (shim_browser_popup_url(3, pop, sizeof pop) != stub_len("https://pop.example/")) return -3;
	if (!stub_same(pop, "https://pop.example/")) return -4;
	return 100;
}
`;

function probe(name: string): number {
	const source = `${SHIM_STUB}\n${readEvents()}\n${PROBE}`;
	const hash = createHash("sha256").update(source).digest("hex").slice(0, 16);
	const path = join(tmpdir(), `crust-browser-url-${hash}.c`);
	writeFileSync(path, source);
	const lib = cc({
		source: path,
		symbols: { [name]: { args: [], returns: FFIType.i32 } },
	});
	return Number((lib.symbols as unknown as Record<string, () => number>)[name]?.() ?? -99999);
}

function readEvents(): string {
	// The unit is two parts: the handlers, then the registration and URL readbacks that name their
	// statics. Joined here the way `shim-source.ts` joins them.
	return `${readShimPart("58_browser_events.c")}\n${readShimPart("59_browser_urls.c")}`;
}

describe("a browser event's URL is the one the decision saw", () => {
	test("two surfaces' popups each read back their own URL", () => {
		expect(probe("probe_two_popups")).toBe(100);
	});

	test("an over-long URL is refused, not cut into another host's prefix", () => {
		expect(probe("probe_two_popups")).toBe(100);
	});

	test("a popup read cannot answer a navigation", () => {
		expect(probe("probe_nav_slot")).toBe(100);
	});
});
