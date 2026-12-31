import { app } from "crust";
import { definePlugin } from "crust/plugin";

const greeting = definePlugin({
	name: "greeting",
	commands: {
		greet: ({ name }: { name?: string }) => {
			const who = typeof name === "string" && name.length > 0 ? name : "there";
			const answer = `hello ${who}, from a plugin`;
			console.log(`plugin: ${answer}`);
			return answer;
		},
	},
});

async function main(): Promise<void> {
	app.use(greeting);

	app.command("greet", ({ name }) => {
		const answer = `hello ${typeof name === "string" && name.length > 0 ? name : "there"}`;
		console.log(`greet: ${answer}`);
		return answer;
	});

	app.on("ready", () => {
		console.log("window open");
	});

	// Closing the window ends the app instead of leaving the pump running.
	app.on("window-all-closed", () => {
		console.log("window closed; quitting");
	});

	await app.run();
}

void main();
