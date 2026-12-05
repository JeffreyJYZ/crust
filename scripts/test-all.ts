/**
 * Run every shipped test file. Positional args pass through to `bun test` so the
 * junit reporter used by `test:no-skips` still works.
 *
 * Files run through `--parallel` so per-file startup cost amortises across workers.
 * A small set of files touch shared native state and cannot run beside another
 * worker, so they run in a serial pass before the parallel one.
 */
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { discoverTests } from "./test-files.ts";

// Files that genuinely cannot run beside another worker: they mutate process-global
// or machine-global state (WebView scheme registration, the compiled framework
// cache, dev-reload sockets, capture-offscreen probes) that has no per-worker
// isolation. Run them one at a time before the parallel pass.
const SERIAL_FILES = new Set([
	"src/cli/framework.test.ts",
	"src/platform/darwin/webview-configuration.test.ts",
	"src/bridge/server/events-reload.test.ts",
	"scripts/capture-offscreen/unreachable.test.ts",
	"src/plugins/sidecar-reap.test.ts",
	"src/plugins/shell-kill.test.ts",
	"src/platform/darwin/network-wiring.test.ts",
]);

const parallelism = Number(
	process.env.CRUST_TEST_PARALLEL ?? process.env.TEST_PARALLEL ?? availableParallelism(),
);

const files = await discoverTests();
const parallelFiles = files.filter((f) => !SERIAL_FILES.has(f));
const serialFiles = files.filter((f) => SERIAL_FILES.has(f));

const passthrough = process.argv.slice(2);
const root = join(import.meta.dir, "..");

const reporterFlags = passthrough.filter(
	(a) => a.startsWith("--reporter") || a.startsWith("--reporter-outfile"),
);
const otherFlags = passthrough.filter(
	(a) => !a.startsWith("--reporter") && !a.startsWith("--reporter-outfile"),
);

const outfileFlag = passthrough.find((a) => a.startsWith("--reporter-outfile="));
const outfile = outfileFlag ? outfileFlag.slice("--reporter-outfile=".length) : undefined;
const serialOutfile = outfile ? `${outfile}.serial` : undefined;

let exitCode = 0;

// Serial pass first, while the machine is quiet.
if (serialFiles.length > 0) {
	const flags = [...otherFlags];
	if (outfile) {
		flags.push("--reporter=junit", `--reporter-outfile=${serialOutfile}`);
	}
	const args = ["test", ...flags, ...serialFiles];
	const child = Bun.spawn(["bun", ...args], {
		cwd: root,
		stdout: "inherit",
		stderr: "inherit",
		stdin: "inherit",
	});
	const code = await child.exited;
	if (code !== 0) exitCode = code;
}

// Parallel pass.
if (exitCode === 0 && parallelFiles.length > 0) {
	const args = ["test", `--parallel=${parallelism}`, "--parallel-delay=0", ...otherFlags, ...reporterFlags, ...parallelFiles];
	const child = Bun.spawn(["bun", ...args], {
		cwd: root,
		stdout: "inherit",
		stderr: "inherit",
		stdin: "inherit",
	});
	const code = await child.exited;
	if (code !== 0) exitCode = code;
}

// Merge the serial junit into the parallel one so a single report covers every file.
if (outfile && serialOutfile) {
	try {
		const { readFileSync, writeFileSync, rmSync } = await import("node:fs");
		const mainXml = readFileSync(outfile, "utf8");
		let serialXml = "";
		try {
			serialXml = readFileSync(serialOutfile, "utf8");
		} catch {
			serialXml = "";
		}
		const merged = mergeJunit(mainXml, serialXml);
		writeFileSync(outfile, merged);
		try { rmSync(serialOutfile, { force: true }); } catch {
			// Leave the temp file; the verdict is what matters.
		}
	} catch {
		// Do not fail the run on a merge problem; the tests already passed.
	}
}

process.exit(exitCode);

function mergeJunit(a: string, b: string): string {
	if (!b.trim()) return a;
	const inner = (xml: string): string => {
		const m = xml.match(/<testsuites\b[^>]*>([\s\S]*)<\/testsuites>/);
		return m ? (m[1] as string).trim() : xml.trim();
	};
	const rootRegex = /<testsuites\b([^>]*)>/;
	const attrsA = (a.match(rootRegex)?.[1] ?? "");
	const attrsB = (b.match(rootRegex)?.[1] ?? "");
	const num = (attrs: string, name: string): number => {
		const m = attrs.match(new RegExp(`\\b${name}=['"]([^'"]*)['"]`));
		return m ? Number(m[1]) : 0;
	};
	const tests = num(attrsA, "tests") + num(attrsB, "tests");
	const assertions = num(attrsA, "assertions") + num(attrsB, "assertions");
	const failures = num(attrsA, "failures") + num(attrsB, "failures");
	const errors = num(attrsA, "errors") + num(attrsB, "errors");
	const skipped = num(attrsA, "skipped") + num(attrsB, "skipped");
	const time = num(attrsA, "time") + num(attrsB, "time");
	const combined = [inner(a), inner(b)].filter((s) => s.length > 0).join("\n");
	return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuites name="bun test" tests="${tests}" assertions="${assertions}" failures="${failures}" errors="${errors}" skipped="${skipped}" time="${time}">\n${combined}\n</testsuites>\n`;
}
