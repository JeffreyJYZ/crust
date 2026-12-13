import { app } from "crust";
import { definePlugin } from "crust/plugin";

const greeting = definePlugin({
	name: "greeting",
	commands: {
		greet: ({ name }: { name?: string }) => {
			const who = typeof name === "string" && name.length > 0 ? name : "there";
			const answer = `hello ${who}, from a plugin`;
			console.log(`  plugin    greeting.greet answered: ${answer}`);
			return answer;
		},
	},
});

async function main(): Promise<void> {
	app.use(greeting);

	app.command("greet", ({ name }) => {
		const answer = `hello ${typeof name === "string" && name.length > 0 ? name : "there"}`;
		console.log(`  greet     ${answer} (page call answered)`);
		return answer;
	});

	app.on("ready", () => {
		console.log("  window    Hello crust is open, 900x640");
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