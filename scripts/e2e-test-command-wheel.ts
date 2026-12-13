import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { captureFrontmost, clearSurvivors, Verdict } from "./e2e-harness.ts";
import { alive, provision, runCli } from "./e2e-test-command-lib.ts";

const TEST_LINES = [
	'await capture.waitForText("#wheel", "0");',
	'const before = await capture.query("#wheel");',
	"// A wheel with a positive delta must not count: the page only counts a WheelEvent with deltaY < 0.",
	"await drive.scroll({ at: { x: 120, y: 80 }, deltaY: 120 });",
	'const positive = await capture.query("#wheel");',
	'console.log("positive wheel text", positive.text);',
	'if (positive.text !== "0") process.exit(1);',
	"await drive.scroll({ at: { x: 120, y: 80 }, deltaY: -120 });",
	'const after = await capture.query("#wheel");',
	'console.log("wheel before", before.text, "after", after.text);',
	'if (after.text !== "3") process.exit(1);',
	"",
].join("\n");

const PAGE_PATCH = `<div id="wheel" style="position: fixed; left: 20px; top: 20px; width: 200px; height: 120px;">0</div>
<script>
	const wheelEl = document.getElementById("wheel");
	wheelEl.addEventListener("wheel", (event) => {
		if (event instanceof WheelEvent && event.deltaY < 0) {
			wheelEl.textContent = String(Number(wheelEl.textContent) + 1);
		}
	});
</script>`;

export async function wheelScenario(
	verdict: Verdict,
	before: string | undefined,
): Promise<number[]> {
	const check = verdict.check.bind(verdict);
	const dir = await mkdtemp(join(tmpdir(), "crust-e2e-test-wheel-"));
	const spawned: number[] = [];
	try {
		const problem = await provision(dir);
		check("wheel scaffold", problem === undefined, problem ?? "ok");
		if (problem !== undefined) return spawned;
		const htmlPath = join(dir, "public", "index.html");
		const html = await readFile(htmlPath, "utf8");
		await writeFile(htmlPath, html.replace("</body>", `${PAGE_PATCH}\n</body>`));
		await writeFile(join(dir, "test.ts"), TEST_LINES);
		const run = await runCli(dir, 60, 120_000);
		spawned.push(run.pid);
		const why = run.code === null ? "the deadline killed it" : `exit ${run.code}`;
		check("wheel exit", run.code === 0, why);
		const stdoutPath = run.evidence ? join(run.evidence, "test.stdout.log") : "";
		const stdout = stdoutPath ? await readFile(stdoutPath, "utf8").catch(() => "") : "";
		const fired = stdout.includes("wheel before 0 after 3");
		check("wheel fired", fired, stdout.trim() || "no stdout");
		const positiveHeld = stdout.includes("positive wheel text 0");
		check("positive wheel did not count", positiveHeld, stdout.trim() || "no stdout");
		const after = (await captureFrontmost().catch(() => undefined))?.name;
		const focused = before !== undefined && after === before;
		check(
			"wheel focus untouched",
			focused,
			`before ${String(before)} during ${run.during.join(" > ") || "none"} after ${String(after)}`,
		);
		const runtime = (run.manifest?.pids ?? {}) as Record<string, number>;
		const pid = runtime.runtime;
		check(
			"wheel runtime gone",
			pid !== undefined && !alive(pid),
			pid === undefined ? "no pid" : `pid ${pid}`,
		);
		return spawned;
	} finally {
		for (const pid of spawned) {
			try {
				process.kill(-pid, "SIGKILL");
			} catch {}
			try {
				process.kill(pid, "SIGKILL");
			} catch {}
		}
		await clearSurvivors(dir).catch(() => undefined);
		await rm(dir, { recursive: true, force: true }).catch(() => undefined);
	}
}
