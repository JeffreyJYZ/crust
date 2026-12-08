import { app } from "crust";

async function main(): Promise<void> {
	// One command is the whole backend: the Svelte page calls it on mount, so a
	// built app proves the window, the bridge and this handler in one line.
	app.command("greet", ({ name }) => {
		const answer = `hello ${typeof name === "string" && name.length > 0 ? name : "there"}`;
		console.log(`  greet     ${answer} (page call answered)`);
		return answer;
	});

	app.on("ready", () => {
		console.log("  window    open");
	});

	// Closing the window ends the app instead of leaving the pump running.
	app.on("window-all-closed", () => {
		console.log("  window    closed; quitting");
	});

	await app.run();
}

main().catch((error: unknown) => {
	console.error(error);
	process.exit(1);
});
