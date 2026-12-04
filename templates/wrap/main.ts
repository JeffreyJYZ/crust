// The backend for one wrapped page. There is no app command: the chrome page talks
// to the `browser` and `window` plugins directly, and the capability table in
// crust.config.ts names exactly those actions.
//
// The window opens, the page opens its surface, and closing that window ends the
// app rather than leaving the pump running.
//
// An offline bundle serves itself: `site-server.ts` listens on the app's own fixed
// loopback port, started here so the surface's origin exists before the first
// window asks for it, and closed with the last window so no port is left behind.
// Remote mode passes port 0 and starts nothing.

import { app } from "crust";

import { startSiteServer } from "./site-server.ts";

const site = startSiteServer({ port: {{site_port}}, dir: "{{site_dir}}" });

app.on("ready", () => {
	console.log("  window    open");
});

app.on("window-all-closed", () => {
	site?.close();
	console.log("  window    closed; quitting");
});

app.on("before-quit", () => {
	site?.close();
});

await app.run();