import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { captureFrontmost, clearSurvivors, Verdict } from "./e2e-harness.ts";
import { alive, provision, runCli } from "./e2e-test-command-lib.ts";

const TEST_LINES = [
	'await capture.waitForText("#zone", "idle");',
	"const files = [",
	'	{ name: "a.txt", type: "text/plain", base64: btoa("alpha") },',
	'	{ name: "b.txt", type: "text/plain", base64: btoa("beta") },',
	"];",
	"const entered = await drive.dragEnter(40, 40, { files });",
	'console.log("enter", entered.type, entered.files);',
	'if (entered.type !== "dragenter" || entered.files !== 2) process.exit(1);',
	"const over = await drive.dragOver(40, 40, { files });",
	'console.log("over", over.type, over.target.data["data-state"]);',
	'if (over.target.data["data-state"] !== "over") process.exit(1);',
	"const dropped = await drive.drop(40, 40, { files });",
	'console.log("drop", dropped.defaultPrevented, dropped.target.data["data-state"]);',
	'if (!dropped.defaultPrevented || dropped.target.data["data-state"] !== "dropped 2") process.exit(1);',
	"const left = await drive.dragLeave(40, 40, { files });",
	'console.log("leave", left.type);',
	'if (left.type !== "dragleave") process.exit(1);',
	'const value = await drive.eval("1 + 1");',
	'console.log("eval", JSON.stringify(value));',
	"if (!value.ok || value.value !== 2) process.exit(1);",
	'const promised = await drive.eval("Promise.resolve(41)", { awaitPromise: true });',
	'console.log("promised", JSON.stringify(promised));',
	"if (!promised.ok || promised.value !== 41) process.exit(1);",
	'let thrown = "";',
	"try { await drive.eval(\"(() => { throw new Error('boom') })()\"); } catch (error) { thrown = String(error && error.message); }",
	'console.log("refused", thrown);',
	'if (!thrown.includes("boom")) process.exit(1);',
	'let bare = "";',
	'try { await drive.eval("Promise.resolve(1)"); } catch (error) { bare = String(error && error.message); }',
	'console.log("bare", bare);',
	'if (!bare.includes("awaitPromise")) process.exit(1);',
	"",
].join("\n");

const PAGE_PATCH = `<div id="zone" data-state="idle" style="position: fixed; left: 0; top: 0; width: 200px; height: 100px; z-index: 9999;">idle</div>
<script>
	const zone = document.getElementById("zone");
	zone.addEventListener("dragover", (event) => {
		event.preventDefault();
		zone.dataset.state = "over";
	});
	zone.addEventListener("drop", (event) => {
		event.preventDefault();
		zone.dataset.state = "dropped " + event.dataTransfer.files.length;
	});
</script>`;

export async function dndScenario(verdict: Verdict, before: string | undefined): Promise<number[]> {
	const check = verdict.check.bind(verdict);
	const dir = await mkdtemp(join(tmpdir(), "crust-e2e-test-dnd-"));
	const spawned: number[] = [];
	try {
		const problem = await provision(dir);
		check("dnd scaffold", problem === undefined, problem ?? "ok");
		if (problem !== undefined) return spawned;
		const htmlPath = join(dir, "public", "index.html");
		const html = await readFile(htmlPath, "utf8");
		await writeFile(htmlPath, html.replace("</body>", `${PAGE_PATCH}\n</body>`));
		await writeFile(join(dir, "test.ts"), TEST_LINES);
		const run = await runCli(dir, 60, 120_000);
		spawned.push(run.pid);
		const why = run.code === null ? "the deadline killed it" : `exit ${run.code}`;
		check("dnd exit", run.code === 0, why);
		const stdoutPath = run.evidence ? join(run.evidence, "test.stdout.log") : "";
		const stdout = stdoutPath ? await readFile(stdoutPath, "utf8").catch(() => "") : "";
		check("drop answered the page", stdout.includes("drop true dropped 2"), stdout.trim());
		check("eval answered a value", stdout.includes('"value":2'), stdout.trim());
		check("eval refused a thrown expression", stdout.includes("refused boom"), stdout.trim());
		check("eval refused a bare promise", stdout.includes("awaitPromise"), stdout.trim());
		const after = (await captureFrontmost().catch(() => undefined))?.name;
		const focused = before !== undefined && after === before;
		check(
			"dnd focus untouched",
			focused,
			`before ${String(before)} during ${run.during.join(" > ") || "none"} after ${String(after)}`,
		);
		const runtime = (run.manifest?.pids ?? {}) as Record<string, number>;
		const pid = runtime.runtime;
		check(
			"dnd runtime gone",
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
