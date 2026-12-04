/**
 * The scratch app the wrap-page proof launches: a real crust runtime whose one window loads the
 * served page as `dev.url`, so no bridge serves it and `window.crust` is the page's own stub.
 *
 * `main.ts` runs a second, tiny server: the page posts its report there, and the app prints it as
 * one `  page      report <json>` line, which is the line `probe` waits for. It also prints its
 * pid, so the runner can prove the process that owned the window is gone afterwards.
 */

/** A config with no bridge page: the window loads `pageOrigin` instead. */
export function configSource(pageOrigin: string, appId: string): string {
	return `import type { CrustConfig } from "crust";

export default {
  app: { id: ${JSON.stringify(appId)}, name: "Wrap page e2e", version: "0.1.0" },
  windows: [{ label: "main", url: "/", width: 900, height: 700, title: "Wrap page e2e" }],
  dev: { url: ${JSON.stringify(pageOrigin)} },
} satisfies CrustConfig;
`;
}

/** The backend: relay the page's report to stdout, name the pid, then run the app normally. */
export function mainSource(reportPort: number): string {
	return `import { app } from "crust";

Bun.serve({
  hostname: "127.0.0.1",
  port: ${reportPort},
  async fetch(request) {
    if (new URL(request.url).pathname !== "/report") {
      return new Response("not found", { status: 404 });
    }
    const body = await request.text();
    console.log("  page      report " + body);
    return new Response("ok", { headers: { "access-control-allow-origin": "*" } });
  },
});
console.log("  page      pid " + process.pid);
app.on("window-all-closed", () => app.quit());
await app.run();
`;
}

/** A free localhost port, claimed and released before the app binds it for the report relay. */
export async function freePort(): Promise<number> {
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch: () => new Response(""),
	});
	const port = server.port;
	await server.stop(true);
	if (port === undefined) throw new Error("wrap page: could not claim a report port");
	return port;
}
