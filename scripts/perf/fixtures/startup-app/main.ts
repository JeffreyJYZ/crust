/**
 * The fixture's entry, exactly the shape a user's `main.ts` has: mount one plugin,
 * listen for `ready`, then `await app.run()`. The `startup` plugin is what the probe
 * page calls after its first frame, and `probe.ts` hands the anchors to the driver.
 */
import { app } from "crust";
import { definePlugin } from "crust/plugin";
import { mark, report } from "./probe.ts";

mark("entryRan");

app.use(
	definePlugin({
		name: "startup",
		commands: {
			report: ({ json }: { json: string }) => {
				mark("reportAt");
				report.resolve(JSON.parse(json) as Record<string, number>);
				return { written: true };
			},
		},
	}),
);

app.on("ready", () => mark("readyEvent"));

await app.run();
mark("runReturned");
