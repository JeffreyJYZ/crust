/**
 * Run every shipped test file. Positional args pass through to `bun test` so the
 * junit reporter used by `test:no-skips` still works.
 *
 * Files run through `--parallel` so per-file startup cost amortises across workers.
 * A small set of files touch shared native state (WebView scheme registration,
 * the compiled-framework cache) and cannot run beside another worker, so they
 * run in a serial pass before the parallel one.
 */
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { discoverTests } from "./test-files.ts";

// Files that genuinely cannot run beside another worker: they mutate process-global
// or machine-global state (WebView scheme registration, the compiled framework
// cache) that has no per-worker isolation. Run them one at a time after the
// parallel pass.
const SERIAL_FILES = new Set([
	"src/cli/framework.test.ts",
	"src/platform/darwin/webview-configuration.test.ts",
	"src/bridge/server/events-reload.test.ts",
	"scripts/capture-offscreen/unreachable.test.ts",
]);

const parallelism = Number(
	process.env.CRUST_TEST_PARALLEL ?? process.env.TEST_PARALLEL ?? availableParallelism(),
);

const files = await discoverTests();
const parallelFiles = files.filter((f) => !SERIAL_FILES.has(f));
const serialFiles = files.filter((f) => SERIAL_FILES.has(f));

const passthrough = process.argv.slice(2);
const root = join(import.meta.dir, "..");

// Reporter flags only belong on the parallel pass; the serial pass re-runs them
// without a reporter so its results do not overwrite the parallel report.
const reporterFlags = passthrough.filter(
	(a) => a.startsWith("--reporter") || a.startsWith("--reporter-outfile"),
);
const otherFlags = passthrough.filter(
	(a) => !a.startsWith("--reporter") && !a.startsWith("--reporter-outfile"),
);

let exitCode = 0;

if (serialFiles.length > 0) {
	const args = ["test", ...otherFlags, ...serialFiles];
	const child = Bun.spawn(["bun", ...args], {
		cwd: root,
		stdout: "inherit",
		stderr: "inherit",
		stdin: "inherit",
	});
	const code = await child.exited;
	if (code !== 0) exitCode = code;
}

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

process.exit(exitCode);
