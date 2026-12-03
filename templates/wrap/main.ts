// The backend for one wrapped page. There is no app command: the chrome page talks
// to the `browser` and `window` plugins directly, and the capability table in
// crust.config.ts names exactly those actions.
//
// The window opens, the page opens its surface, and closing that window ends the
// app rather than leaving the pump running.

app.on("ready", () => {
	console.log("  window    open");
});

app.on("window-all-closed", () => {
	console.log("  window    closed; quitting");
});

await app.run();