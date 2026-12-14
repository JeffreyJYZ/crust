/**
 * Driven by crust's own test surface: `bun run test:drive`.
 *
 * Run under `crust test`, the runner injects `drive` and `capture`; run under
 * plain `bun test`, neither exists and the file skips instead of failing.
 * The Finder gesture itself cannot be synthesised (no API creates a
 * FileSystemDirectoryEntry), so this drives everything after the drop.
 */
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { TestPage } from "crust/test";

type Drive = TestPage["drive"];
type Capture = TestPage["capture"];

const drive = (globalThis as { drive?: Drive }).drive;
const capture = (globalThis as { capture?: Capture }).capture;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const project = process.cwd();
const fixture = join(import.meta.dir, "fixtures", "tiny-static");

function fail(message: string): never {
	throw new Error(`drive: ${message}`);
}

function pass(message: string): void {
	console.log(`PASS ${message}`);
}

async function main(api: Drive, shot: Capture): Promise<void> {
	// The pipeline reuses .work/app and .out/<name>; reset only the two paths this run owns.
	rmSync(join(project, ".work", "app"), { recursive: true, force: true });
	rmSync(join(project, ".out", "tiny-static"), { recursive: true, force: true });
	mkdirSync(join(project, ".work"), { recursive: true });
	mkdirSync(join(project, ".out"), { recursive: true });

	const read = async (selector: string) => {
		const result = await shot.query(selector);
		if (!result.exists) fail(`${selector} is not in the page`);
		return result;
	};

	await shot.waitForText("#drop-zone", "Drop a project folder");
	pass("app is up and idle");

	// 1. Can `drive` dispatch HTML5 drag events? Its drag is pointer + mouse only.
	const before = (await read("#drop-zone")).attributes["data-drag-over"];
	await api.drag({ x: 380, y: 320 }, { x: 420, y: 340 }, { steps: 5 });
	const after = (await read("#drop-zone")).attributes["data-drag-over"];
	if (before !== "false" || after !== "false") {
		fail(`drive.drag changed the drag state: ${before} -> ${after}`);
	}
	pass("drive cannot dispatch drag events: a pointer drag left data-drag-over=false");

	// 2. A synthetic DragEvent in the page does drive the visible state.
	await api.click("#__crustLabDrag");
	let dragOver = "false";
	for (let i = 0; i < 50 && dragOver !== "true"; i++) {
		await sleep(100);
		dragOver = (await read("#drop-zone")).attributes["data-drag-over"] ?? "false";
	}
	if (dragOver !== "true") fail("a synthetic dragover did not set the drop zone's drag state");
	const zone = await read("#drop-zone");
	if (!(zone.attributes.class ?? "").includes("ring-2")) {
		fail(`the drop zone got no ring: ${zone.attributes.class}`);
	}
	pass("synthetic DragEvent sets the visible drag-over state (ring-2 on the zone)");

	// 3. Run the same pipeline a drop ends in, through the seam.
	await api.type("#__crustLabPath", fixture);
	const typed = await read("#__crustLabPath");
	if (typed.value !== fixture) fail(`the path input holds ${typed.value}, not ${fixture}`);
	await api.click("#__crustLabRun");

	const visited = new Set<string>();
	const deadline = Date.now() + 600_000;
	let last = await read("#drop-zone");
	for (;;) {
		last = await read("#drop-zone");
		const state = last.attributes["data-state"] ?? "";
		visited.add(state);
		if (state === "done") break;
		if (state === "failed" || state === "unsupported") {
			fail(`run ended ${state}: ${last.attributes["data-last-log"] ?? "no log"}`);
		}
		if (Date.now() > deadline) {
			fail(`run still ${state} after 600 s; last log: ${last.attributes["data-last-log"] ?? "none"}`);
		}
		await sleep(250);
	}
	if (!visited.has("building")) fail(`state machine never visited building: ${[...visited].join(" -> ")}`);
	pass(`state machine visited ${[...visited].join(" -> ")}`);

	const logCount = Number(last.attributes["data-logs"] ?? "0");
	if (!(logCount >= 3)) fail(`only ${logCount} shell-output lines appeared`);
	pass(`${logCount} shell-output log lines`);

	// 4. The build really happened on disk, not just in the page.
	const outDir = join(project, ".out", "tiny-static");
	const entries = existsSync(outDir) ? readdirSync(outDir) : [];
	const appEntry = entries.find((entry) => entry.endsWith(".app"));
	if (!appEntry) fail(`no .app under ${outDir}: [${entries.join(", ")}]`);
	pass(`a .app exists on disk: .out/tiny-static/${appEntry}`);

	// 5. Capture at done.
	const picture = await shot("main");
	if (!picture.ok) fail(`capture refused: ${JSON.stringify(picture)}`);
	pass(`capture at done: ${picture.width}x${picture.height} @${picture.scale}x, ${picture.png.length} base64 chars`);
}

if (!drive || !capture) {
	console.log("drive.test.ts: no drive/capture globals; run it with `bun run test:drive`");
} else {
	await main(drive, capture);
}
