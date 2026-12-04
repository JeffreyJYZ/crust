import { startBridge } from "../src/bridge/server.ts";
import { testPlugin } from "../src/bridge/server/fixtures.ts";
import { Verdict } from "./harness/verdict.ts";

async function main(): Promise<number> {
	const verdict = new Verdict();
	const bridge = startBridge({
		handlers: [testPlugin],
		assets: {
			"/index.html": "<html><body>app</body></html>",
			"/site/index.html": "<html><body>site</body></html>",
		},
	});
	try {
		const htmlResponse = await fetch(`${bridge.url}/site/item`, {
			headers: { accept: "text/html" },
		});
		verdict.check("status 404", htmlResponse.status === 404, `got ${htmlResponse.status}`);
		verdict.check(
			"content-type",
			htmlResponse.headers.get("content-type") === "text/html; charset=utf-8",
			`got ${htmlResponse.headers.get("content-type")}`,
		);
		const html = await htmlResponse.text();
		verdict.check("names path", html.includes("/site/item"), "rendered text did not name the requested path");
		verdict.check("not offline copy", html.includes("offline copy"), "rendered text did not say the page is not in the offline copy");
		verdict.check("has back", html.includes("history.back()"), "rendered text has no history.back() button");
		verdict.check("no unauthorized", !html.includes('"unauthorized"'), "body leaked the unauthorized envelope");
		verdict.check("not json envelope", !html.trim().startsWith("{"), "body parsed as the JSON envelope");
		const titleMatch = /<title>([^<]*)<\/title>/.exec(html);
		const title = titleMatch !== null ? (titleMatch[1] ?? "") : "";
		verdict.check("title readable", title.length > 0, `title = ${title || "none"}`);
		console.log(`observed body text: ${html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()}`);

		const fetchResponse = await fetch(`${bridge.url}/site/item`, {
			headers: { accept: "*/*" },
		});
		verdict.check("fetch stays json", fetchResponse.status === 404, `got ${fetchResponse.status}`);
		const body = (await fetchResponse.json()) as { error?: { code?: string } };
		verdict.check("fetch envelope", body?.error?.code === "not-found", `got ${JSON.stringify(body)}`);

		await bridge.stop();
		return verdict.report("e2e-wrap-offline");
	} catch (error) {
		await bridge.stop().catch(() => undefined);
		throw error;
	}
}

try {
	process.exit(await main());
} catch (error) {
	console.log(`e2e-wrap-offline: FAIL  ${error instanceof Error ? error.message : String(error)}`);
	process.exit(1);
}