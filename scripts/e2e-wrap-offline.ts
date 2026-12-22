import { startBridge } from "../src/bridge/server.ts";
import { testPlugin } from "../src/bridge/server/fixtures.ts";
import { rm } from "node:fs/promises";
import { captureFrontmost, guardFocus, restoreFocus, Verdict } from "./e2e-harness.ts";
import { runOfflineProof } from "./browser/wrap-offline-proof.ts";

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
	} catch (error) {
		await bridge.stop().catch(() => undefined);
		throw error;
	}

	const frontmost = guardFocus();
	const proof = await runOfflineProof();
	try {
		const click = (proof.probeResult.click ?? {}) as Record<string, unknown>;
		const state = (proof.probeResult.state ?? {}) as Record<string, unknown>;
		const query = (proof.probeResult.query ?? {}) as Record<string, unknown>;
		const queryText =
			typeof query.text === "string"
				? query.text
				: typeof query.content === "string"
					? query.content
					: JSON.stringify(query);

		console.log(`click answer: ${JSON.stringify(click)}`);
		console.log(`state url: ${String(state.url)}`);
		console.log(`query returned: ${queryText}`);

		verdict.check(
			"click answered ok",
			click.ok === true && JSON.stringify(click).toLowerCase().includes("clicked"),
			`answer ${JSON.stringify(click)}`,
		);
		verdict.check("state url navigated", String(state.url).includes("/site/item?id=1"), `url = ${String(state.url)}`);
		verdict.check("body names /site/item", queryText.includes("/site/item"), "body did not name /site/item");
		verdict.check("body mentions offline copy", queryText.includes("offline copy"), "body did not mention offline copy");
		verdict.check("body no unauthorized", !queryText.includes('"unauthorized"'), "body leaked unauthorized");
		verdict.check("body not json envelope", !queryText.trim().startsWith("{"), "body parsed as JSON envelope");

		verdict.check(
			"app gone",
			proof.pid !== undefined && proof.alive === "" && proof.survivors.length === 0,
			proof.pid === undefined
				? "the app printed no pid"
				: `pid ${proof.pid} ${proof.alive === "" ? "is gone" : "is still alive"}; ${proof.survivors.length} process(es) matching the scratch app`,
		);

		const now = await captureFrontmost();
		verdict.check("focus unchanged", now?.name === frontmost?.name, `frontmost ${frontmost?.name ?? "unknown"} before, ${now?.name ?? "unknown"} after`);
	} finally {
		await rm(proof.scratch, { recursive: true, force: true }).catch(() => undefined);
		await restoreFocus(frontmost, { activated: true });
		await Bun.sleep(400);
	}
	return verdict.report("e2e-wrap-offline");
}

try {
	process.exit(await main());
} catch (error) {
	console.log(`e2e-wrap-offline: FAIL  ${error instanceof Error ? error.message : String(error)}`);
	process.exit(1);
}
