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
