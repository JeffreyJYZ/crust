import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { runCommand, survivorsOf } from "../e2e-harness.ts";

const REPO = resolve(import.meta.dir, "../..");
const RUNTIME = join(REPO, "src/runtime.ts");
const APP_TIMEOUT_MS = 30_000;

export interface OfflineProof {
	scratch: string;
	pid: number | undefined;
	stdout: string;
	stderr: string;
	probeResult: Record<string, unknown>;
	survivors: number[];
	alive: string;
}

function delay(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function runOfflineProof(): Promise<OfflineProof> {
	const scratch = await mkdtemp(join(tmpdir(), "crust-e2e-wrap-offline-"));
	await mkdir(join(scratch, "public", "site"), { recursive: true });
	await mkdir(join(scratch, "node_modules"), { recursive: true });
	await symlink(REPO, join(scratch, "node_modules", "crust"), "dir");

	await writeFile(
		join(scratch, "public", "index.html"),
		`<!doctype html><html><head><meta charset="utf-8"><title>chrome</title></head><body><script src="/probe.js"></script></body></html>`,
		"utf8",
	);
	await writeFile(
		join(scratch, "public", "site", "index.html"),
		`<!doctype html><html><head><meta charset="utf-8"><title>site</title><link rel="stylesheet" href="/site/asset.css"></head><body><a id="story" href="/site/item?id=1">comments</a></body></html>`,
		"utf8",
	);
	await writeFile(join(scratch, "public", "site", "asset.css"), "body{color:#000}", "utf8");
	await writeFile(
		join(scratch, "public", "probe.js"),
		`(async () => {
  const result = {};
  try { await window.crust.ready; result.ready = true; } catch (e) { result.ready = { error: String(e) }; }
  try { result.open = await window.crust.invoke("browser", "open", { label: "tab-1", url: "/site/index.html", insets: { top: 0, right: 0, bottom: 0, left: 0 } }); } catch (e) { result.open = { error: String(e) }; }
  await new Promise((r) => setTimeout(r, 500));
  try { result.click = await window.crust.invoke("testing", "click", { selector: "#story", label: "tab-1" }); } catch (e) { result.click = { error: String(e) }; }
  await new Promise((r) => setTimeout(r, 1200));
  try { result.state = await window.crust.invoke("browser", "state", { label: "tab-1" }); } catch (e) { result.state = { error: String(e) }; }
  try { result.query = await window.crust.invoke("testing", "query", { selector: "body", label: "tab-1" }); } catch (e) { result.query = { error: String(e) }; }
  throw new Error("PROBE " + JSON.stringify(result));
})();`,
		"utf8",
	);

	const appId = `land.jyz.e2e-wrap-offline-${Date.now()}`;
	const config = join(scratch, "crust.config.ts");
	const entry = join(scratch, "main.ts");
	await writeFile(
		config,
		`import type { CrustConfig } from "crust";

export default {
  app: { id: ${JSON.stringify(appId)}, name: "Wrap offline e2e", version: "0.1.0" },
  windows: [{ label: "main", url: "/", width: 900, height: 700, title: "Wrap offline e2e" }],
  browser: { origins: ["self"] },
  testing: { activation: "none" },
  logging: { console: true },
} satisfies CrustConfig;
`,
		"utf8",
	);
	await writeFile(
		entry,
		`import { app } from "crust";

console.log("  page      pid " + process.pid);
app.on("window-all-closed", () => app.quit());
await app.run();
`,
		"utf8",
	);

	const child = Bun.spawn({
		cmd: ["/usr/bin/env", "CRUST_TEST=1", process.execPath, RUNTIME, "--config", config, "--entry", entry],
		cwd: scratch,
		stdin: "ignore",
		stdout: "pipe",
		stderr: "pipe",
		detached: true,
	});

	let stdout = "";
	let stderr = "";
	let settled = false;
	const decoder = new TextDecoder();
	const consume = (stream: "out" | "err", chunk: Uint8Array): void => {
		const text = decoder.decode(chunk, { stream: true });
		if (stream === "out") stdout += text;
		else stderr += text;
	};
	const pumping = Promise.all([
		(async () => {
			for await (const chunk of child.stdout) consume("out", chunk);
		})(),
		(async () => {
			for await (const chunk of child.stderr) consume("err", chunk);
		})(),
	]).catch(() => undefined);

	const exited = child.exited.then(() => {
		settled = true;
		return "exit" as const;
	});

	let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
	const deadline = new Promise<"timeout">((resolve) => {
		deadlineTimer = setTimeout(() => resolve("timeout"), APP_TIMEOUT_MS);
	});

	// Wait until PROBE appears in either stream.
	let outcome: "match" | "exit" | "timeout" = "timeout";
	while (true) {
		if (stdout.includes("PROBE") || stderr.includes("PROBE")) {
			outcome = "match";
			break;
		}
		const raced = await Promise.race([exited, delay(200).then(() => "tick" as const), deadline]);
		if (raced === "exit") {
			outcome = "exit";
			break;
		}
		if (raced === "timeout") {
			outcome = "timeout";
			break;
		}
	}

	if (deadlineTimer !== undefined) clearTimeout(deadlineTimer);

	// Kill child.
	try {
		process.kill(-child.pid, "SIGTERM");
	} catch {
		try {
			process.kill(child.pid, "SIGTERM");
		} catch {}
	}
	await Promise.race([exited, delay(5000)]);
	if (!settled) {
		try {
			process.kill(-child.pid, "SIGKILL");
		} catch {
			try {
				process.kill(child.pid, "SIGKILL");
			} catch {}
		}
	}
	await Promise.race([exited, delay(2000)]);
	await Promise.race([pumping, delay(500)]);

	const combined = stdout + "\n" + stderr;
	const probeLine = combined.split("\n").find((line) => line.includes("PROBE"));
	let probeResult: Record<string, unknown> = {};
	if (probeLine !== undefined) {
		const idx = probeLine.indexOf("PROBE ");
		const json = idx >= 0 ? probeLine.slice(idx + "PROBE ".length).trim() : "";
		const start = json.indexOf("{");
		const end = json.lastIndexOf("}");
		if (start >= 0 && end > start) {
			try {
				probeResult = JSON.parse(json.slice(start, end + 1)) as Record<string, unknown>;
			} catch {
				// Leave empty.
			}
		}
	}

	const pidMatch = /^\s*page\s+pid\s+(\d+)\s*$/m.exec(stdout);
	const pid = pidMatch ? Number(pidMatch[1]) : undefined;
	const alive =
		pid === undefined ? "unknown" : (await runCommand(["ps", "-o", "pid=", "-p", String(pid)], REPO)).stdout.trim();
	const survivors = await survivorsOf(scratch);

	if (outcome === "timeout") console.log(`${stdout}\n${stderr}`);

	return { scratch, pid, stdout, stderr, probeResult, survivors, alive };
}