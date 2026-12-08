// The backend for one wrapped page. There is no app command: the chrome page talks
// to the `browser` and `window` plugins directly, and the capability table in
// crust.config.ts names exactly those actions.
//
// The window opens, the page opens its surface, and closing that window ends the
// app rather than leaving the pump running.
//
// An offline bundle needs no server of its own: `crust build` embeds `public/` (the
// bundle under `public/site/`) into the binary, and the bridge serves it from the app's
// own origin. `browser.origins: ["self"]` authorises exactly that origin, and the
// surface's start URL `/site/index.html` resolves against it. Remote mode names the
// wrapped origin in the config instead, and starts nothing.

import { app } from "crust";

async function main(): Promise<void> {
	app.on("ready", () => {
		console.log("  window    open");
	});

	app.on("window-all-closed", () => {
		console.log("  window    closed; quitting");
	});

	await app.run();
}

main().catch((error: unknown) => {
	console.error(error);
	process.exit(1);
});
