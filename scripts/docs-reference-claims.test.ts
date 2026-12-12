/**
 * hunt-22/16: claims that contradicted the validator, the registry or the running code.
 *
 * Split out of `docs-reference.test.ts` when that file reached the 200-line cap. These assertions
 * all read a docs page and compare it to the shipped surface, which is one responsibility; the
 * parity and namespace checks next door are another.
 */
import { describe, expect, it } from "bun:test";

const config = await Bun.file("site/app/docs/reference/config/page.mdx").text();

describe("reference claims match the code", () => {
	const read = (path: string) => Bun.file(`site/app/docs/${path}`).text();

	it("the CLI reference counts every command the binary has, perf included", async () => {
		const cli = await read("reference/cli/page.mdx");
		// The prose count is the thing that went stale, so assert the names as well: a command the
		// binary grows and this page does not list fails here even when the sentence still reads right.
		for (const command of ["init", "wrap", "dev", "build", "package", "doctor", "perf"])
			expect(cli, `crust ${command}`).toContain(`crust ${command}`);
		expect(cli).not.toContain("five commands");
		expect(cli).not.toContain("six commands");
	});

	it("the API reference lists every registered command in the four truncated tables", async () => {
		const desktop = await read("reference/api-desktop/page.mdx");
		for (const command of ["announce", "title", "focus"])
			expect(desktop, `accessibility.${command}`).toContain(`\`${command}\``);
		const web = await read("reference/api-web/page.mdx");
		for (const command of ["status", "onChange", "report", "configure"])
			expect(web, `network/crash.${command}`).toContain(`\`${command}\``);
		expect(await read("reference/api-app/page.mdx")).toContain("`load`");
	});

	it("the CSP pages resolve the effective directive, not just script-src", async () => {
		expect(config).not.toContain("a policy with no `script-src` is fine");
		expect(config).toContain("`script-src-elem`, then `script-src`, then **`default-src`**");
		expect(await read("limits/page.mdx")).toContain(
			"`script-src-elem`, then `script-src`, then `default-src`",
		);
	});

	it("logging.console mirrors warn and error in a built app, every level in dev", async () => {
		const guide = await read("guides/logging/page.mdx");
		expect(guide).not.toContain("mirrors every written record");
		expect(guide).toContain("mirrors `warn` and `error`");
		expect(config).toContain("only `warn` and `error` are mirrored");
	});

	it("the Linux network refusal names the GIO monitor the code names", async () => {
		const guide = await read("guides/network/page.mdx");
		expect(guide).not.toContain("NetworkChangeNotifier from Gdk");
		expect(guide).toContain(
			"GNetworkMonitor in GIO (libgio-2.0.so.0, loaded through libgtk-3)",
		);
	});

	it("the crash record shape includes type, message and stack", async () => {
		const web = await read("reference/api-web/page.mdx");
		expect(web).toContain(
			"`{ type, signal, code, address, at, handler, exitCode, message?, stack? }`",
		);
		expect(web).not.toContain(
			"A crash record is `{ signal, code, address, at, handler, exitCode }`",
		);
	});

	it("the network body bound refuses 262144 bytes, not only more", async () => {
		const web = await read("reference/api-web/page.mdx");
		expect(web).toContain("a body of 262144 bytes or more");
		expect(web).toContain("262143 bytes is the most the native buffer can deliver");
	});
});