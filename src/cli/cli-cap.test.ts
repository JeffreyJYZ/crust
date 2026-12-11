/**
 * The numeric `wrap` caps through the real entry point: cac parses a bare `3` into the number 3,
 * so `--max-pages 3`, `--depth 1` and `--max-bytes 1000` must reach the crawl, not be refused as
 * "needs a whole number, got \"3\"". A local `Bun.serve` site makes the cap observable in the
 * report, and the three refusals prove a bad value is still refused before any scaffold is made.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, expect, test } from "bun:test";

const CLI = join(import.meta.dir, "index.ts");
const scratch: string[] = [];
const servers: Array<ReturnType<typeof Bun.serve>> = [];

interface Run {
	out: string;
	err: string;
	code: number;
}

afterEach(async () => {
	for (const server of servers.splice(0)) server.stop(true);
	for (const dir of scratch.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function runCli(args: string[]): Promise<Run> {
	const child = Bun.spawn({
		cmd: [process.execPath, "run", CLI, ...args],
		stdout: "pipe",
		stderr: "pipe",
	});
	const [out, err, code] = await Promise.all([
		new Response(child.stdout).text(),
		new Response(child.stderr).text(),
		child.exited,
	]);
	return { out, err, code };
}

async function scratchDir(): Promise<string> {
	const dir = await mkdtemp(join(tmpdir(), "crust-cli-cap-"));
	scratch.push(dir);
	return dir;
}

/** A real same-origin site, so the crawl's own caps are what the assertions read. */
function siteServer(routes: Record<string, string>): string {
	const server = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		fetch: (request) => {
			const body = routes[new URL(request.url).pathname];
			return new Response(body ?? "not found", {
				status: body === undefined ? 404 : 200,
				headers: { "content-type": "text/html; charset=utf-8" },
			});
		},
	});
	servers.push(server);
	return `http://127.0.0.1:${server.port}`;
}

/** `crust wrap <origin>/ --site --dir <fresh> --name cap <caps>`. */
async function wrapSite(origin: string, caps: string[]): Promise<Run> {
	const dir = await scratchDir();
	return runCli(["wrap", `${origin}/`, "--site", "--dir", dir, "--name", "cap", ...caps]);
}

test("--max-pages 3 stops the crawl at three pages and names the cap", async () => {
	const links = Array.from({ length: 5 }, (_, at) => `<a href="/p${at}">p</a>`).join("");
	const routes: Record<string, string> = { "/": links };
	for (let at = 0; at < 5; at++) routes[`/p${at}`] = `<p>page ${at}</p>`;
	const run = await wrapSite(siteServer(routes), ["--max-pages", "3"]);
	expect([run.code, run.err]).toEqual([0, ""]);
	expect(run.out).toContain("pages     3 written");
	expect(run.out).toContain("cap 3");
});

test("--depth 1 bundles the entry and its links, --depth 0 the entry alone", async () => {
	const origin = siteServer({
		"/": '<a href="/a">a</a>',
		"/a": '<a href="/deep">deep</a>',
		"/deep": "<p>deep</p>",
	});
	const one = await wrapSite(origin, ["--depth", "1"]);
	expect([one.code, one.err]).toEqual([0, ""]);
	expect(one.out).toContain("pages     2 written");
	expect(one.out).toContain("depth 1");
	const zero = await wrapSite(origin, ["--depth", "0"]);
	expect([zero.code, zero.err]).toEqual([0, ""]);
	expect(zero.out).toContain("pages     1 written");
});

test("--max-bytes 1000 refuses a document over the cap, naming the cap that bit", async () => {
	const origin = siteServer({ "/": `<html><body>${"x".repeat(4096)}</body></html>` });
	const run = await wrapSite(origin, ["--max-bytes", "1000"]);
	expect(run.code).toBe(1);
	expect(run.out).not.toContain("pages ");
	// `refusalSummary` names the cap by reason, not its number; the count is what proves 1000 bit.
	expect(run.err).toContain("bytes 1");
});

test("a non-numeric cap is refused by name for every flag", async () => {
	for (const flag of ["--max-pages", "--depth", "--max-bytes"]) {
		const run = await runCli(["wrap", "https://example.invalid/", flag, "abc"]);
		expect([flag, run.code, run.out]).toEqual([flag, 1, ""]);
		expect(run.err).toContain(`${flag} needs a whole number, got "abc"`);
	}
});

test("a decimal, an empty and a negative cap are still refused", async () => {
	const decimal = await runCli(["wrap", "https://example.invalid/", "--max-pages", "1.5"]);
	expect(decimal.code).toBe(1);
	expect(decimal.err).toContain('--max-pages needs a whole number, got "1.5"');
	const empty = await runCli(["wrap", "https://example.invalid/", "--max-pages", ""]);
	expect(empty.code).toBe(1);
	expect(empty.err).toContain('--max-pages needs a whole number, got ""');
	const negative = await runCli(["wrap", "https://example.invalid/", "--max-pages", "-1"]);
	expect(negative.code).toBe(1);
	expect(negative.err).toContain("crust: ");
});
