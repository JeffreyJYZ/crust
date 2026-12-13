import { existsSync } from "node:fs";
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { applyTokens, nameTokens } from "../src/cli/scaffold.ts";

export const REPO_ROOT = resolve(import.meta.dir, "..");
export const CLI = join(REPO_ROOT, "src/cli/index.ts");

export interface Run {
	code: number | null;
	err: string;
	during: string[];
	pid: number;
	evidence?: string;
	manifest?: Record<string, unknown>;
}

export function killGroup(pid: number): void {
	for (const target of [-pid, pid]) {
		try {
			process.kill(target, "SIGKILL");
			return;
		} catch {}
	}
}

export function alive(pid: number): boolean {
	const ps = Bun.spawnSync(["ps", "-p", String(pid)], { stdout: "ignore", stderr: "ignore" });
	return ps.exitCode === 0;
}

export async function runCli(dir: string, seconds: number, budgetMs: number): Promise<Run> {
	const child = Bun.spawn({
		cmd: ["bun", "run", CLI, "test", "test.ts", "--dir", dir, "--seconds", String(seconds)],
		cwd: REPO_ROOT,
		stdin: "ignore",
		stdout: "pipe",
		stderr: "pipe",
		detached: true,
	});
	const pumped = Promise.all([
		new Response(child.stderr).text(),
		new Response(child.stdout).text(),
	]);
	let exited = false;
	const settled = child.exited.then((code) => {
		exited = true;
		return code;
	});
	const during: string[] = [];
	const sampling = (async () => {
		while (!exited) {
			const front = await (await import("./e2e-harness.ts")).captureFrontmost().catch(() => undefined);
			if (front !== undefined) during.push(front.name);
			await Bun.sleep(300);
		}
	})();
	const outcome = await Promise.race([settled, Bun.sleep(budgetMs).then(() => "deadline")]);
	if (outcome === "deadline") killGroup(child.pid);
	const [err] = await pumped.catch(() => [""]);
	await sampling;
	const base = join(dir, ".crust", "test");
	const last = (await readdir(base).catch(() => [] as string[])).sort().at(-1);
	const evidence = last === undefined ? undefined : join(base, last);
	const parsed = evidence
		? await readFile(join(evidence, "manifest.json"), "utf8").catch(() => "null")
		: "null";
	return {
		code: outcome === "deadline" ? null : (outcome as number),
		err,
		during,
		pid: child.pid,
		evidence,
		manifest: JSON.parse(parsed) ?? undefined,
	};
}

export async function provision(dir: string): Promise<string | undefined> {
	await cp(join(REPO_ROOT, "templates", "default"), dir, { recursive: true });
	const tokens = nameTokens("crust-e2e-test");
	for (const file of ["package.json", "crust.config.ts", join("public", "index.html")])
		await writeFile(join(dir, file), applyTokens(await readFile(join(dir, file)), tokens));
	const install = Bun.spawnSync(["bun", "install"], { cwd: dir, stdout: "pipe", stderr: "pipe" });
	if (install.exitCode !== 0) return `bun install: ${install.stderr.toString().trim()}`;
	return undefined;
}

export { existsSync };
