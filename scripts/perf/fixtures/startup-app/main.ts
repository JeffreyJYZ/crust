/**
 * The fixture's entry, exactly the shape a user's `main.ts` has: mount one plugin,
 * listen for `ready`, then `await app.run()`. The `startup` plugin is what the probe
 * page calls after its first frame, and `probe.ts` hands the anchors to the driver.
 *
 * A compiled arm has no driver around it, so with `CRUST_STARTUP_OUT` set this entry
 * writes the same sample shape itself and exits. Both arms run this one file, and the
 * writer runs only after the first frame, so the measured path is identical.
 */
import { writeFileSync } from "node:fs";
import { app } from "crust";
import { definePlugin } from "crust/plugin";
import { mark, probeMarks, report } from "./probe.ts";

const shippedOut = process.env.CRUST_STARTUP_OUT;
if (shippedOut !== undefined) mark("entryFirstLine");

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

if (shippedOut !== undefined) {
	const anchors = await Promise.race([
		report.promise,
		new Promise<never>((_, reject) =>
			setTimeout(() => reject(new Error("no first-frame report in 20000 ms")), 20_000),
		),
	]);
	const processStart = Date.now() - process.uptime() * 1000;
	const marks: Record<string, number> = { processStart: 0 };
	for (const [name, at] of Object.entries({ ...probeMarks(), ...anchors })) {
		marks[name] = at - processStart;
	}
	const totalMs = (anchors.firstRafAt ?? 0) - processStart;
	writeFileSync(
		shippedOut,
		`${JSON.stringify({
			label: process.env.CRUST_STARTUP_LABEL ?? "shipped",
			mode: "app-shipped",
			marks,
			totalMs,
			painted: anchors.firstRafAt !== undefined,
			app: process.execPath,
		})}\n`,
	);
	process.exit(anchors.firstRafAt === undefined ? 1 : 0);
}
