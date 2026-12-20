/**
 * Run every shipped test file. Positional args pass through to `bun test` so the
 * junit reporter used by `test:no-skips` still works.
 *
 * Files run through `--parallel` so per-file startup cost amortises across workers.
 * A small set of files touch shared native state and cannot run beside another
 * worker, so they run in a serial pass before the parallel one.
 *
 * Both passes hand their file list to `bun test --files-from` (Bun 1.5): the list
 * goes to a temp file, so hundreds of discovered paths never hit a command-line
 * length ceiling, and the list order is the run order.
 */
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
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

/** The `--files-from` list body: one repo-relative path per line. */
export function buildFileList(files: string[]): string {
	return `${files.join("\n")}\n`;
}

/**
 * Split the passthrough argv: `--reporter*` flags ride both passes, everything
 * else rides neither junit nor files-from, and the outfile derives the serial
 * pass's own report file.
 */
export function splitPassthrough(argv: string[]): {
	reporterFlags: string[];
	otherFlags: string[];
	outfile: string | undefined;
	serialOutfile: string | undefined;
} {
	const reporterFlags = argv.filter(
		(a) => a.startsWith("--reporter") || a.startsWith("--reporter-outfile"),
	);
	const otherFlags = argv.filter(
		(a) => !a.startsWith("--reporter") && !a.startsWith("--reporter-outfile"),
	);
	const outfileFlag = argv.find((a) => a.startsWith("--reporter-outfile="));
	const outfile = outfileFlag ? outfileFlag.slice("--reporter-outfile=".length) : undefined;
	const serialOutfile = outfile ? `${outfile}.serial` : undefined;
	return { reporterFlags, otherFlags, outfile, serialOutfile };
}

async function spawnTest(args: string[], root: string): Promise<number> {
	const child = Bun.spawn(["bun", ...args], {
		cwd: root,
		stdout: "inherit",
		stderr: "inherit",
		stdin: "inherit",
	});
	return await child.exited;
}

async function main(): Promise<number> {
	const parallelism = Number(
		process.env.CRUST_TEST_PARALLEL ?? process.env.TEST_PARALLEL ?? availableParallelism(),
	);
	const files = await discoverTests();
	const parallelFiles = files.filter((f) => !SERIAL_FILES.has(f));
	const serialFiles = files.filter((f) => SERIAL_FILES.has(f));

	const { reporterFlags, otherFlags, outfile, serialOutfile } = splitPassthrough(
		process.argv.slice(2),
	);
	const root = join(import.meta.dir, "..");

	let exitCode = 0;
	const listDir = await mkdtemp(join(tmpdir(), "crust-test-files-"));
	try {
		// Serial pass first, while the machine is quiet.
		if (serialFiles.length > 0) {
			const listPath = join(listDir, "serial.txt");
			await writeFile(listPath, buildFileList(serialFiles));
			const flags = [...otherFlags];
			if (outfile) {
				flags.push("--reporter=junit", `--reporter-outfile=${serialOutfile}`);
			}
			const code = await spawnTest(["test", ...flags, `--files-from=${listPath}`], root);
			if (code !== 0) exitCode = code;
		}

		// Parallel pass.
		if (exitCode === 0 && parallelFiles.length > 0) {
			const listPath = join(listDir, "parallel.txt");
			await writeFile(listPath, buildFileList(parallelFiles));
			const args = [
				"test",
				`--parallel=${parallelism}`,
				"--parallel-delay=0",
				...otherFlags,
				...reporterFlags,
				`--files-from=${listPath}`,
			];
			const code = await spawnTest(args, root);
			if (code !== 0) exitCode = code;
		}
	} finally {
		await rm(listDir, { recursive: true, force: true });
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
			try {
				rmSync(serialOutfile, { force: true });
			} catch {
				// Leave the temp file; the verdict is what matters.
			}
		} catch {
			// Do not fail the run on a merge problem; the tests already passed.
		}
	}

	return exitCode;
}

if (import.meta.main) process.exit(await main());

function mergeJunit(a: string, b: string): string {
	if (!b.trim()) return a;
	const inner = (xml: string): string => {
		const m = xml.match(/<testsuites\b[^>]*>([\s\S]*)<\/testsuites>/);
		return m ? (m[1] as string).trim() : xml.trim();
	};
	const rootRegex = /<testsuites\b([^>]*)>/;
	const attrsA = a.match(rootRegex)?.[1] ?? "";
	const attrsB = b.match(rootRegex)?.[1] ?? "";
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
