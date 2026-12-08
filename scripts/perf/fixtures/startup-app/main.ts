/**
 * The fixture's entry, exactly the shape a user's `main.ts` has: mount one plugin,
 * listen for `ready`, then `await app.run()`. The `startup` plugin is what the probe
 * page calls after its first frame, and `probe.ts` hands the anchors to the driver.
 *
 * A compiled arm has no driver around it, so with `CRUST_STARTUP_OUT` set this entry
 * takes the same conditions snapshot the dev drivers take, writes the same sample
 * shape itself and exits. Both arms run this one file, and the writer runs only after
 * the first frame, so the measured path is identical. The sample carries both origins:
 * first frame from process start, and first frame from after the snapshot, so the
 * harness rows every arm pays can be removed from a comparison instead of landing on
 * one side of it.
 */
import { writeFileSync } from "node:fs";
import { app, definePlugin } from "crust";
import { shimOrigin } from "../../../../src/platform/darwin/shim-loader.ts";
import { snapshot } from "../../conditions.ts";
import { mark, probeMarks, report } from "./probe.ts";

async function main(): Promise<void> {
	const shippedOut = process.env.CRUST_STARTUP_OUT;
	if (shippedOut !== undefined) {
		mark("entryFirstLine");
		// At this arm's first line, the earliest point its own code runs, like the
		// drivers. Skipping it would leave ~21 ms of harness in the dev arm alone.
		await snapshot();
		mark("conditionsDone");
	}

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
		const stamps = probeMarks();
		const marks: Record<string, number> = { processStart: 0 };
		for (const [name, at] of Object.entries({ ...stamps, ...anchors })) {
			marks[name] = at - processStart;
		}
		const totalMs = (anchors.firstRafAt ?? 0) - processStart;
		const afterSnapshotMs = (anchors.firstRafAt ?? 0) - (stamps.conditionsDone ?? processStart);
		writeFileSync(
			shippedOut,
			`${JSON.stringify({
				label: process.env.CRUST_STARTUP_LABEL ?? "shipped",
				mode: "app-shipped",
				marks,
				totalMs,
				afterSnapshotMs,
				painted: anchors.firstRafAt !== undefined,
				app: process.execPath,
				shim: shimOrigin(),
			})}\n`,
		);
		process.exit(anchors.firstRafAt === undefined ? 1 : 0);
	}
}

// No top-level await: `bun build --compile --bytecode` refuses it, and this entry is the
// shipped-arm fixture the budget measures. The awaits keep their order inside `main`, and
// the snapshot still sits at the first line after module evaluation.
main().catch((error: unknown) => {
	console.error(error);
	process.exit(1);
});
