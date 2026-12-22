/**
 * E2E for the appearance of a scaffolded offline wrap bundle: the wrapped page must render with
 * its stylesheet applied, not as a blank or unstyled frame. The app is launched passively
 * (`testing.activation: "none"`), so no app activates and the frontmost app is unchanged.
 *
 * The capture is the app's own `window.capture` (the same readback the capture probes use), written
 * to a temp PNG. The PNG is decoded here to prove it is not one flat colour and that its dominant
 * colour is the fixture's background.
 */

import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dominantColor } from "./browser/wrap-appearance-color.ts";
import { configSource, mainSource, pageHtml } from "./browser/wrap-appearance-fixture.ts";
import { join, resolve } from "node:path";

import { captureFrontmost, guardFocus, probe, restoreFocus, runCommand, survivorsOf, Verdict } from "./e2e-harness.ts";
import { decodePng } from "./probe-capture-png.ts";

const REPO = resolve(import.meta.dir, "..");
const RUNTIME = join(REPO, "src/runtime.ts");
const APP_TIMEOUT_MS = 30_000;
const CAPTURE_PATH = join(tmpdir(), `wrap-appearance-${Date.now()}.png`);
const REPORT_PORT_HOLDER = { port: 0 };

function pidOf(stdout: string): number | undefined {
	const match = /^\s*page\s+pid\s+(\d+)\s*$/m.exec(stdout);
	return match ? Number(match[1]) : undefined;
}

async function main(): Promise<number> {
	if (process.platform !== "darwin") {
		console.log(`e2e-wrap-appearance: SKIP  ${process.platform}`);
		return 1;
	}
	const verdict = new Verdict();
	const scratch = await mkdtemp(join(tmpdir(), "crust-e2e-wrap-appearance-"));
	const frontmost = guardFocus();
	try {
		await mkdir(join(scratch, "node_modules"), { recursive: true });
		await mkdir(join(scratch, "public"), { recursive: true });
		await symlink(REPO, join(scratch, "node_modules", "crust"), "dir");

		const reportPort = await (async () => {
			const s = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("") });
			const p = s.port ?? 0;
			await s.stop(true);
			return p;
		})();
		REPORT_PORT_HOLDER.port = reportPort;

		const BG = "#3a7bd5";
		await writeFile(join(scratch, "public", "index.html"), pageHtml(reportPort, BG), "utf8");
		await writeFile(join(scratch, "public", "extra.css"), "body{font-family:sans-serif}", "utf8");

		const appId = `land.jyz.e2e-wrap-appearance-${Date.now()}`;
		const config = join(scratch, "crust.config.ts");
		const entry = join(scratch, "main.ts");
		await writeFile(config, configSource(appId), "utf8");
		await writeFile(entry, mainSource(CAPTURE_PATH, reportPort), "utf8");

		const run = await probe({
			command: ["/usr/bin/env", "CRUST_TEST=1", process.execPath, RUNTIME, "--config", config, "--entry", entry],
			cwd: scratch,
			match: /page\s+capture/,
			timeoutMs: APP_TIMEOUT_MS,
		});
		if (run.matched === null) console.log(`${run.stdout}\n${run.stderr}`);

		// parse report
		const reportLine = run.stdout
			.split("\n")
			.map((l) => l.trim())
			.find((l) => /^page\s+report/.test(l));
		let report: { styleSheets?: number; href?: string; resolved?: string } = {};
		if (reportLine) {
			const idx = reportLine.indexOf("report ");
			const json = idx >= 0 ? reportLine.slice(idx + "report ".length).trim() : "";
			const s = json.indexOf("{");
			const e = json.lastIndexOf("}");
			if (s >= 0 && e > s) {
				try {
					report = JSON.parse(json.slice(s, e + 1));
				} catch {}
			}
		}

		const pid = pidOf(run.stdout);
		const alive =
			pid === undefined
				? "unknown"
				: (await runCommand(["ps", "-o", "pid=", "-p", String(pid)], REPO)).stdout.trim();
		const survivors = await survivorsOf(scratch);

		verdict.check("capture ran", run.matched !== null, run.matched ?? `no capture; ended ${run.ended}`);
		verdict.check(
			"styleSheets non-empty",
			(report.styleSheets ?? 0) > 0,
			`styleSheets=${report.styleSheets ?? "none"}`,
		);
		const resolved = report.resolved ?? "";
		const bundlePrefix = `http://127.0.0.1`;
		verdict.check(
			"anchor inside bundle",
			resolved.startsWith(bundlePrefix),
			`resolved=${resolved || "none"}`,
		);

		// PNG analysis
		let pngBytes: Uint8Array | undefined;
		try {
			pngBytes = await Bun.file(CAPTURE_PATH).bytes();
		} catch {}
		if (pngBytes) {
			const measured = decodePng(pngBytes);
			const flat = measured.differing === 0;
			verdict.check("PNG not flat", !flat, `differing=${measured.differing}`);
			const dom = dominantColor(pngBytes);
			verdict.check("dominant colour", dom === BG, `dominant=${dom} expected=${BG}`);
			console.log(`PNG  ${CAPTURE_PATH}`);
			console.log(`measured  width=${measured.width} height=${measured.height} differing=${measured.differing} colours=${measured.colours}`);
			console.log(`dominant colour ${dom}`);
		} else {
			verdict.check("PNG written", false, "capture file missing");
		}

		verdict.check(
			"app gone",
			pid !== undefined && alive === "" && survivors.length === 0,
			pid === undefined
				? "the app printed no pid"
				: `pid ${pid} ${alive === "" ? "is gone" : "is still alive"}; ${survivors.length} process(es) matching the scratch app`,
		);

		const now = await captureFrontmost();
		verdict.check(
			"focus unchanged",
			now?.name === frontmost?.name,
			`frontmost ${frontmost?.name ?? "unknown"} before, ${now?.name ?? "unknown"} after`,
		);
		console.log(`PNG path ${CAPTURE_PATH}`);
	} finally {
		await rm(scratch, { recursive: true, force: true }).catch(() => undefined);
		await restoreFocus(frontmost, { activated: false });
		await Bun.sleep(400);
	}
	return verdict.report("e2e-wrap-appearance");
}

try {
	process.exit(await main());
} catch (error) {
	console.log(`e2e-wrap-appearance: FAIL  ${error instanceof Error ? error.message : String(error)}`);
	process.exit(1);
}