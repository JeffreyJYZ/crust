/** CLI for the interaction-latency harness, split out to keep the driver small. */
import { resolve } from "node:path";
import { cac } from "cac";
import { runInteraction } from "./interaction.ts";

const root = resolve(import.meta.dir, "../..");
const cli = cac("interaction");
cli.command("measure", "run one interaction-latency probe")
	.option("--label <name>", "sample label", { default: "lat-core" })
	.option("--mode <name>", "core | paint | windows | launch", { default: "core" });
const parsed = cli.parse(["bun", "interaction", ...process.argv.slice(2)], { run: false });

if (process.argv[2] !== "measure") {
	cli.outputHelp();
	process.exitCode = 1;
} else {
	const label = String(parsed.options.label ?? "lat-core");
	if (!/^[a-zA-Z0-9][a-zA-Z0-9-]*$/.test(label)) {
		console.log(`interaction: FAIL bad label ${label}`);
		process.exitCode = 1;
	} else {
		const out = resolve(root, "docs/reviews/perf/interaction", `${label}.json`);
		process.exitCode = await runInteraction(label, String(parsed.options.mode ?? "core"), out);
	}
}
