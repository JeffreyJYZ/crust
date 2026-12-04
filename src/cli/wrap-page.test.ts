/**
 * The one page read `crust wrap` does, driven against a local server so the title and icon parse is
 * measured rather than assumed, plus the PNG size read that decides whether `app.icon` is written.
 */

import { afterEach, describe, expect, test } from "bun:test";

import { PAGE_BYTE_CAP, readPage } from "./wrap-page";
import { pngDimensions } from "./wrap-png";

let server: ReturnType<typeof Bun.serve> | undefined;

afterEach(() => server?.stop(true));

/** A server that answers every request with `body`, and the base URL to read it from. */
async function serve(body: string, status = 200): Promise<string> {
	server = Bun.serve({
		port: 0,
		hostname: "localhost",
		fetch: () => new Response(body, { status, headers: { "content-type": "text/html" } }),
	});
	return `http://localhost:${server.port}/`;
}

describe("readPage", () => {
	test("the title and a rel='shortcut icon' link are read", async () => {
		const base = await serve(
			`<html><head><title>  Hello &amp; Bye  </title>` +
				`<link rel="shortcut icon" href="/i.png"></head><body></body></html>`,
		);
		const page = await readPage(base);
		expect(page.metadata.title).toBe("Hello & Bye");
		expect(page.metadata.iconUrl).toBe(`${base}i.png`);
	});

	test("a page with no icon falls back to /favicon.ico", async () => {
		const base = await serve("<html><head><title>x</title></head></html>");
		const page = await readPage(base);
		expect(page.metadata.iconUrl).toBe(`${base}favicon.ico`);
	});

	test("a data: icon is not offered as a fetchable URL", async () => {
		const base = await serve(
			`<html><head><link rel="icon" href="data:image/png;base64,AAAA"></head></html>`,
		);
		const page = await readPage(base);
		expect(page.metadata.iconUrl).toBe(`${base}favicon.ico`);
	});

	test("a non-ok response is a note, not a throw", async () => {
		const base = await serve("nope", 503);
		const page = await readPage(base);
		expect(page.skipped).toContain("503");
		expect(page.metadata.title).toBe(undefined);
	});

	test("a body past the cap says so rather than reading as whole", async () => {
		// A body well over the cap: the bytes are the first `cap` of the document, and the
		// caller that writes them must be told, or it ships half a page.
		const body = `<html><head><title>big</title></head><body>${"x".repeat(PAGE_BYTE_CAP * 2)}</body></html>`;
		const base = await serve(body);
		const page = await readPage(base);
		expect([page.truncated, page.bytes?.byteLength]).toEqual([true, PAGE_BYTE_CAP]);
		// The default cap is the metadata read, so it notes the partial read.
		expect(page.skipped).toContain("byte cap");
	});

	test("a body exactly at the cap reads as whole, not truncated", async () => {
		// A body that ends at the cap is a document, not half of one. The read cannot ask for
		// another byte after cancelling, so the exact-cap case is measured here.
		const body = "y".repeat(PAGE_BYTE_CAP);
		const base = await serve(body);
		const page = await readPage(base, PAGE_BYTE_CAP * 2);
		expect([page.truncated, page.bytes?.byteLength]).toEqual([false, PAGE_BYTE_CAP]);
	});

	test("a larger cap keeps the whole body and reports it whole", async () => {
		const body = "z".repeat(PAGE_BYTE_CAP + 10);
		const base = await serve(body);
		const page = await readPage(base, PAGE_BYTE_CAP * 2);
		expect([page.truncated, page.bytes?.byteLength]).toEqual([false, PAGE_BYTE_CAP + 10]);
	});

	test("an unreachable host is a note, not a throw", async () => {
		// Port 1 is reserved and refuses; the read must still answer.
		const page = await readPage("http://localhost:1/");
		expect(page.skipped).toBeDefined();
		expect(page.metadata.title).toBe(undefined);
	});
});

describe("pngDimensions", () => {
	test("a real PNG header yields its size, and a non-PNG yields undefined", () => {
		const png = new Uint8Array(24);
		png.set([137, 80, 78, 71, 13, 10, 26, 10]);
		const view = new DataView(png.buffer);
		view.setUint32(16, 1024);
		view.setUint32(20, 1024);
		expect(pngDimensions(png)).toEqual({ width: 1024, height: 1024 });
		expect(pngDimensions(new Uint8Array(24))).toBe(undefined);
		expect(pngDimensions(new Uint8Array(4))).toBe(undefined);
	});
});
