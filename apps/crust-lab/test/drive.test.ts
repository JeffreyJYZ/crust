/**
 * Driven by crust's own test surface: `bun run test:drive`.
 *
 * The Finder directory drop stays untested: no API builds a FileSystemDirectoryEntry.
 * Run under `crust test`, the runner injects `drive` and `capture`; under plain `bun test`
 * neither exists and the file skips instead of failing.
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

	const zone = await read("#drop-zone");
	const cx = Math.round(zone.rect.x + zone.rect.width / 2);
	const cy = Math.round(zone.rect.y + zone.rect.height / 2);

	// 1. The drag verbs. A real drag sends dragenter then dragover, and the app's ring is driven
	// by dragover: dragEnter alone leaves data-drag-over=false.
	await api.dragEnter(cx, cy);
	await api.dragOver(cx, cy);
	let dragOver = "false";
	for (let i = 0; i < 50 && dragOver !== "true"; i++) {
		await sleep(100);
		dragOver = (await read("#drop-zone")).attributes["data-drag-over"] ?? "false";
	}
	if (dragOver !== "true") fail("dragEnter + dragOver did not set data-drag-over");
	pass("drive.dragEnter + dragOver set data-drag-over=true");

	await api.dragLeave(cx, cy);
	dragOver = "true";
	for (let i = 0; i < 50 && dragOver !== "false"; i++) {
		await sleep(100);
		dragOver = (await read("#drop-zone")).attributes["data-drag-over"] ?? "false";
	}
	if (dragOver !== "false") fail("drive.dragLeave did not clear data-drag-over");
	pass("drive.dragLeave cleared data-drag-over");

	// 2. A plain file is refused: the app stays idle and shows its own copy.
	const dropped = await api.drop(cx, cy, {
		files: [{ name: "notes.txt", type: "text/plain", base64: "aGVsbG8=" }],
	});
	if (!dropped.ok || dropped.files !== 1) fail(`drop answered ${JSON.stringify(dropped)}`);
	let zoneText = "";
	for (let i = 0; i < 50 && !zoneText.includes("Drop a folder, not a file"); i++) {
		await sleep(100);
		zoneText = (await read("#drop-zone")).text;
	}
	if (!zoneText.includes("Drop a folder, not a file")) {
		fail(`no refusal copy in the zone: ${JSON.stringify(zoneText)}`);
	}
	const afterDrop = await read("#drop-zone");
	if (afterDrop.attributes["data-state"] !== "idle") {
		fail(`a file drop changed data-state to ${afterDrop.attributes["data-state"]}`);
	}
	pass('a file drop is refused in idle: "Drop a folder, not a file"');

	// 3. The dev-only seam is the only way into the pipeline from the page.
	const seam = await api.eval("typeof window.__crustLabRun");
	if (!seam.ok || seam.value !== "function") fail(`__crustLabRun is ${JSON.stringify(seam)}`);
	pass("__crustLabRun is defined in the dev page");

	const started = await api.eval(`(window.__crustLabRun(${JSON.stringify(fixture)}), "started")`);
	if (!started.ok || started.value !== "started") {
		fail(`eval could not start the run: ${JSON.stringify(started)}`);
	}
	pass("drive.eval started the pipeline through __crustLabRun");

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

	// 4. The build really happened on disk, not just in the page.
	const outDir = join(project, ".out", "tiny-static");
	const entries = existsSync(outDir) ? readdirSync(outDir) : [];
	const appEntry = entries.find((entry) => entry.endsWith(".app"));
	if (!appEntry) fail(`no .app under ${outDir}: [${entries.join(", ")}]`);
	pass(`a .app exists on disk: .out/tiny-static/${appEntry}`);

	// 5. Capture the done state as data, not a picture: under `activation: never` the window is
	//    never shown, so WebKit has no composited picture and window.capture refuses.
	const done = await read("#drop-zone");
	if (done.attributes["data-state"] !== "done") {
		fail(`done state is ${done.attributes["data-state"]}`);
	}
	if (!done.text.includes(".out/tiny-static")) {
		fail(`the done view does not name the output: ${JSON.stringify(done.text)}`);
	}
	pass("done state captured: data-state=done and the view names .out/tiny-static");
}

if (!drive || !capture) {
	console.log("drive.test.ts: no drive/capture globals; run it with `bun run test:drive`");
} else {
	await main(drive, capture);
}
