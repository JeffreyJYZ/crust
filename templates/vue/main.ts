import { app } from "crust";

async function main(): Promise<void> {
	app.command("greet", ({ name }) => {
		const answer = `hello ${typeof name === "string" && name.length > 0 ? name : "there"}`;
		console.log(`  greet     ${answer} (page call answered)`);
		return answer;
	});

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
