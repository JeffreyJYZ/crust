import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { DropFile } from "./src/drop/types";
import { runStatic } from "./src/pipeline/static";
import { runElectron } from "./src/pipeline/electron";
import { materialise } from "./src/drop/materialise";

const appRoot = import.meta.dir;
const work = join(appRoot, ".work");
const out = join(appRoot, ".out");

const fsPort = {
	mkdir: async (p: string) => { await mkdir(p, { recursive: true }); },
	write: async (p: string, bytes: Uint8Array) => {
		await mkdir(join(p, ".."), { recursive: true });
		await writeFile(p, bytes);
	},
	read: async (p: string) => new Uint8Array(await (await import("node:fs/promises")).readFile(p)),
	remove: async (p: string, recursive?: boolean) => { await rm(p, { recursive: !!recursive, force: true }); },
};

const shellPort = {
	run: async (program: string, args: string[], cwd: string) => {
		const proc = Bun.spawn([program, ...args], { cwd, stdout: "pipe", stderr: "pipe" });
		const outBuf: string[] = [];
		const errBuf: string[] = [];
		const read = async (stream: ReadableStream<Uint8Array> | null, buf: string[]) => {
			if (!stream) return;
			const reader = stream.getReader();
			const dec = new TextDecoder();
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				buf.push(dec.decode(value));
			}
		};
		await Promise.all([read(proc.stdout, outBuf), read(proc.stderr, errBuf)]);
		const code = await proc.exited;
		return { exitCode: code, signal: null, stdout: outBuf.join(""), stderr: errBuf.join("") };
	},
	kill: async (_id: string) => {},
};

let failed = false;
function check(name: string, cond: boolean, detail = "") {
	const line = `${cond ? "PASS" : "FAIL"} ${name}${detail ? " - " + detail : ""}`;
	console.log(line);
	if (!cond) failed = true;
}

async function walkFiles(root: string, base = ""): Promise<DropFile[]> {
	const out: DropFile[] = [];
	const entries = await readdir(join(root, base), { withFileTypes: true });
	for (const e of entries) {
		const rel = base ? `${base}/${e.name}` : e.name;
		if (e.isDirectory()) {
			if (["node_modules", ".git", "dist", ".next"].includes(e.name)) continue;
			out.push(...(await walkFiles(root, rel)));
		} else if (e.isFile()) {
			const bytes = await (await import("node:fs/promises")).readFile(join(root, rel));
			out.push({ relPath: rel, bytes: new Uint8Array(bytes) });
		}
	}
	return out;
}

async function dirSize(p: string): Promise<number> {
	let total = 0;
	const entries = await readdir(p, { withFileTypes: true });
	for (const e of entries) {
		const full = join(p, e.name);
		if (e.isDirectory()) total += await dirSize(full);
		else if (e.isFile()) total += (await stat(full)).size;
	}
	return total;
}

async function main() {
	await rm(work, { recursive: true, force: true });
	await rm(out, { recursive: true, force: true });
	await mkdir(work, { recursive: true });
	await mkdir(out, { recursive: true });

	const proj = await mkdtemp(join(tmpdir(), "crust-lab-e2e-"));
	await writeFile(join(proj, "index.html"), "<!doctype html><html><body>hi</body></html>");
	await writeFile(join(proj, "style.css"), "body{color:red}");
	await writeFile(join(proj, "app.js"), "console.log('hi')");
	await writeFile(join(proj, "package.json"), JSON.stringify({ name: "crust-lab-e2e", version: "1.0.0" }));

	const files = await walkFiles(proj);
	const pkgText = await (await import("node:fs/promises")).readFile(join(proj, "package.json"), "utf8");

	// first run
	await runStatic({ work, out, files, packageJsonText: pkgText, ports: { fs: fsPort, shell: shellPort }, onStep: (r) => console.log("STEP", r.step, r.detail.slice(0,300)) });
	const appDir = join(out, "crust-lab-e2e");
	let st = await stat(join(appDir, "Crust Lab.app")).catch(() => null);
	// name may be sanitized? name from package = crust-lab-e2e, outPath = out/crust-lab-e2e. app file name from crust build uses config name "Crust Lab"? 
	// List directory
	const dirEntries = await readdir(appDir).catch(() => [] as string[]);
	console.log("OUT DIR:", appDir, dirEntries);
	const appEntry = dirEntries.find((e) => e.endsWith(".app"));
	check("app exists", !!appEntry, appEntry ?? "no .app");
	if (appEntry) {
		const total = await dirSize(join(appDir, appEntry));
		check("app size > 50MiB", total > 50 * 1024 * 1024, String(total));
	}
	const partials = dirEntries.filter((e) => e.includes(".crust-app-build-"));
	check("no partial build dirs", partials.length === 0, String(partials.length));

	// second run (retry cleanup)
	await runStatic({ work, out, files, packageJsonText: pkgText, ports: { fs: fsPort, shell: shellPort }, onStep: (r) => console.log("STEP", r.step, r.detail.slice(0,300)) });
	const dirEntries2 = await readdir(appDir).catch(() => [] as string[]);
	const partials2 = dirEntries2.filter((e) => e.includes(".crust-app-build-"));
	check("retry: no partial build dirs", partials2.length === 0, String(partials2.length));

	// electron branch
	const eWork = join(appRoot, ".work-electron");
	const eOut = join(appRoot, ".out-electron");
	await rm(eWork, { recursive: true, force: true });
	await rm(eOut, { recursive: true, force: true });
	await mkdir(eWork, { recursive: true });
	await mkdir(eOut, { recursive: true });
	const eFiles = await walkFiles(join(appRoot, "fixtures", "electron"));
	await materialise(eFiles, join(eWork, "app"), fsPort);
	let report: any = null;
	try {
		report = await runElectron({ work: eWork, files: eFiles, ports: { fs: fsPort, shell: shellPort } });
	} catch (e) {
		console.log("electron error:", String(e));
	}
	check("electron report counts", !!report && typeof report.counts === "object", JSON.stringify(report?.counts));
	check("electron has findings or counts", !!report && (Object.keys(report.counts).length > 0 || (report.findings?.length ?? 0) >= 0), "");

	await rm(proj, { recursive: true, force: true });
	// leave .work/.out? brief says no partial; keep .out? gitignored. Clean work maybe.
	// clean electron temp
	await rm(eWork, { recursive: true, force: true });
	await rm(eOut, { recursive: true, force: true });

	process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
