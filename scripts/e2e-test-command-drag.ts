import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFile } from "node:fs/promises";
import { captureFrontmost, clearSurvivors, Verdict } from "./e2e-harness.ts";
import { alive, provision, runCli } from "./e2e-test-command-lib.ts";

const TEST_LINES = [
	'await capture.waitForText("#drag", "0");',
	'const before = await capture.query("#drag");',
	"// A drag with no modifier must not count: the page only counts a move held with shift.",
	"await drive.drag({ x: 20, y: 20 }, { x: 60, y: 20 });",
	'const plain = await capture.query("#drag");',
	'console.log("plain drag text", plain.text);',
	'if (plain.text !== "0") process.exit(1);',
	'await drive.drag({ x: 20, y: 20 }, { x: 60, y: 20 }, { modifiers: ["shift"] });',
	'const after = await capture.query("#drag");',
	'console.log("drag before", before.text, "after", after.text);',
	'if (after.text !== "1") process.exit(1);',
	"",
].join("\n");

const PAGE_PATCH = `<div id="drag">0</div>
<script>
	let down = false, moved = false;
	const dragEl = document.getElementById("drag");
	window.addEventListener("pointerdown", (e) => { if (e.buttons === 1) { down = true; moved = false; } });
	window.addEventListener("pointermove", (e) => { if (down && e.buttons === 1 && e.shiftKey) moved = true; });
	window.addEventListener("pointerup", () => { if (down && moved) dragEl.textContent = "1"; down = false; moved = false; });
</script>`;

export async function dragScenario(
	verdict: Verdict,
	before: string | undefined,
): Promise<number[]> {
	const check = verdict.check.bind(verdict);
	const dir = await mkdtemp(join(tmpdir(), "crust-e2e-test-drag-"));
	const spawned: number[] = [];
	try {
		const problem = await provision(dir);
		check("drag scaffold", problem === undefined, problem ?? "ok");
		if (problem !== undefined) return spawned;
		const htmlPath = join(dir, "public", "index.html");
		const html = await readFile(htmlPath, "utf8");
		await writeFile(htmlPath, html.replace("</body>", `${PAGE_PATCH}\n</body>`));
		await writeFile(join(dir, "test.ts"), TEST_LINES);
		const run = await runCli(dir, 60, 120_000);
		spawned.push(run.pid);
		const why = run.code === null ? "the deadline killed it" : `exit ${run.code}`;
		check("drag exit", run.code === 0, why);
		const stdoutPath = run.evidence ? join(run.evidence, "test.stdout.log") : "";
		const stdout = stdoutPath ? await readFile(stdoutPath, "utf8").catch(() => "") : "";
		const fired = stdout.includes("drag before 0 after 1");
		check("drag fired", fired, stdout.trim() || "no stdout");
		const plainHeld = stdout.includes("plain drag text 0");
		check("plain drag did not count", plainHeld, stdout.trim() || "no stdout");
		const after = (await captureFrontmost().catch(() => undefined))?.name;
		const moved = [after, ...run.during].filter((name) => name !== before);
		const focused = before !== undefined && after === before;
		check(
			"drag focus untouched",
			focused,
			`before ${String(before)} during ${run.during.join(" > ") || "none"} after ${String(after)}`,
		);
		const runtime = (run.manifest?.pids ?? {}) as Record<string, number>;
		const pid = runtime.runtime;
		check(
			"drag runtime gone",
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
