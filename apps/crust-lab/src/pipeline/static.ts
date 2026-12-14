import type { DropFile } from "../drop/types";
import type { FsPort } from "../drop/materialise";
import { hasIndexAnywhere } from "../drop/detect";
import { escapeReason } from "../drop/paths";
import { retryCleanup } from "./cleanup";
import type { PipelinePorts, ShellResult, StepReport } from "./types";

export interface StaticRunOptions {
	work: string;
	out: string;
	files: DropFile[];
	packageJsonText?: string;
	ports: PipelinePorts;
	onStep?: (r: StepReport) => void;
}

function report(opts: StaticRunOptions, step: string, detail: string) {
	opts.onStep?.({ step, detail });
}

function sanitiseId(name: string): string {
	return name.toLowerCase().replace(/[^a-z0-9.\-]/g, "").replace(/^\.+/, "") || "app";
}

function nameFromPackage(text?: string, folder?: string): { name: string; version: string } {
	if (text) {
		try {
			const pkg = JSON.parse(text) as { name?: string; version?: string };
			if (pkg.name) return { name: pkg.name, version: pkg.version ?? "0.1.0" };
		} catch {
			// fall through
		}
	}
	const base = (folder ?? "app").split("/").pop() ?? "app";
	return { name: base, version: "0.1.0" };
}

export async function runStatic(opts: StaticRunOptions): Promise<{ outPath: string }> {
	const { work, out, files, ports } = opts;
	const fs = ports.fs;
	const shell = ports.shell;
	const appDir = `${work}/app`;
	const appPublic = `${appDir}/public`;

	await retryCleanup(work, fs);

	// 1. crust init
	const init = await shell.run("crust", ["init", appDir], work, () => {});
	report(opts, "init", init.stderr || init.stdout || "ok");
	if (init.exitCode !== 0) throw new Error(init.stderr || "crust init failed");

	// 2. empty public, copy dropped tree
	await fs.remove?.(appPublic, true).catch(() => {});
	await fs.mkdir(appPublic);
	for (const f of files) {
		const reason = escapeReason(f.relPath);
		if (reason) throw new Error(`unsafe path: ${reason}`);
		const parts = f.relPath.split("/");
		if (parts.length > 1) await fs.mkdir(`${appPublic}/${parts.slice(0, -1).join("/")}`);
		await fs.write(`${appPublic}/${f.relPath}`, f.bytes);
	}
	const hasIndex = hasIndexHere(files);
	if (!hasIndex) report(opts, "copy", "built, but it has no window");

	// 3. rewrite config
	const pkgText = opts.packageJsonText ?? files.find((f) => f.relPath === "package.json")?.relPath
		? undefined
		: undefined;
	const pkgFile = files.find((f) => f.relPath === "package.json");
	const pkgTextResolved = opts.packageJsonText ?? (pkgFile ? new TextDecoder().decode(pkgFile.bytes) : undefined);
	const { name, version } = nameFromPackage(pkgTextResolved, work);
	const id = sanitiseId(`app.${name}`);
	let configText = "";
	if (fs.read) configText = new TextDecoder().decode(await fs.read(`${appDir}/crust.config.ts`));
	const newConfig = configText
		.replace(/id:\s*"[^"]*"/, `id: "${id}"`)
		.replace(/name:\s*"[^"]*"/, `name: "${name}"`)
		.replace(/version:\s*"[^"]*"/, `version: "${version}"`);
	if (fs.write) await fs.write(`${appDir}/crust.config.ts`, new TextEncoder().encode(newConfig));

	report(opts, "config", `${id} ${name} ${version}`);

	// 4. bun install, doctor, build
	const install = await shell.run("bun", ["install"], appDir, () => {});
	report(opts, "install", install.stderr || install.stdout || "ok");
	if (install.exitCode !== 0) throw new Error(install.stderr || "bun install failed");

	const doctor = await shell.run("crust", ["doctor"], appDir, () => {});
	report(opts, "doctor", doctor.stderr || doctor.stdout || "ok");
	if (doctor.exitCode !== 0) throw new Error(doctor.stderr || "crust doctor failed");

	const build = await shell.run("crust", ["build"], appDir, () => {});
	report(opts, "build", build.stderr || build.stdout || "ok");
	if (build.exitCode !== 0) throw new Error(build.stderr || "crust build failed");

	// 5. copy artifacts
	const outDir = `${out}/${name}`;
	await fs.mkdir(outDir);
	const cpApp = await shell.run("cp", ["-R", `${appDir}/dist/${name}.app`, outDir], work, () => {});
	report(opts, "copy", cpApp.stderr || cpApp.stdout || outDir);
	if (cpApp.exitCode !== 0) throw new Error(cpApp.stderr || "copy app failed");
	const cpDmg = await shell.run("cp", [`${appDir}/dist/${name}-${version}.dmg`, outDir], work, () => {});
	if (cpDmg.exitCode === 0) report(opts, "copy", `dmg ${outDir}`);
	return { outPath: outDir };
}

function hasIndexHere(files: DropFile[]): boolean {
	return files.some((f) => f.relPath === "index.html" || /(^|\/)index\.html$/.test(f.relPath));
}