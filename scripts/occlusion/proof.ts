/** Build once, then launch the same bundle three times with nothing ever activated. */
import { stat } from "node:fs/promises";
import { join } from "node:path";
import {
	captureFrontmost,
	clearSurvivors,
	probe,
	runCommand,
	type Probe,
	type Verdict,
} from "../e2e-harness.ts";
import { lastLine } from "../lib/text.ts";
import { parseAnswers, type Answer } from "./answers.ts";
import {
	APP_NAME,
	ARM_ENV,
	BUILD_TIMEOUT_MS,
	CODESIGN_TIMEOUT_MS,
	DONE_LINE,
} from "./constants.ts";
import { binaryPath, CLI, REPO_ROOT } from "./sandbox.ts";

const POINTER_SCRIPT =
	'ObjC.import("CoreGraphics"); var p = $.CGEventGetLocation($.CGEventCreate(null)); p.x + "," + p.y';

export interface Launch {
	run: Probe;
	answers: Answer[];
	frontmost: Array<string | undefined>;
	pointerBefore: string;
	pointerAfter: string;
	/** Wall time of the launch itself, so each arm reports its own budget use. */
	wallMs: number;
}

/** Read the pointer without moving it, the same Core Graphics call the OS uses. */
async function pointer(): Promise<string> {
	const result = await runCommand(
		["osascript", "-l", "JavaScript", "-e", POINTER_SCRIPT],
		REPO_ROOT,
	);
	return result.code === 0 ? result.stdout.trim() : "unreadable";
}

export async function build(verdict: Verdict, scratch: string): Promise<string | undefined> {
	const built = await runCommand([CLI, "build", "--dir", scratch], REPO_ROOT, {
		timeoutMs: BUILD_TIMEOUT_MS,
	});
	const bundle = join(scratch, "dist", `${APP_NAME}.app`);
	const ok = built.code === 0 && built.stdout.includes(bundle);
	const detail =
		built.ended === "timeout"
			? `crust build was killed at its ${BUILD_TIMEOUT_MS / 1000} s deadline`
			: built.code === 0
				? "crust build exited 0 and named the bundle"
				: lastLine(built.stderr) || lastLine(built.stdout) || "no output";
	if (!verdict.check("build", ok, detail)) {
		if (!ok) console.log(built.stdout + built.stderr);
		return undefined;
	}
	const binary = binaryPath(scratch);
	const info = await stat(binary).catch(() => undefined);
	verdict.check(
		"binary",
		info?.isFile() === true && (info.mode & 0o111) !== 0,
		info?.isFile() === true ? binary : `${binary} is missing`,
	);
	const signature = await runCommand(
		["codesign", "-dv", "--verbose=4", join(scratch, "dist", `${APP_NAME}.app`)],
		REPO_ROOT,
		{ timeoutMs: CODESIGN_TIMEOUT_MS },
	);
	const text = `${signature.stderr}${signature.stdout}`;
	verdict.check(
		"codesign",
		signature.code === 0 && /^Signature=adhoc$/m.test(text),
		lastLine(text) || "codesign -dv printed nothing",
	);
	return binary;
}

/** One arm: no activation, no cursor movement, a per-arm deadline and a proved no-survivor state. */
export async function launch(binary: string, arm: string, budgetMs: number): Promise<Launch> {
	const started = performance.now();
	await clearSurvivors(binary);
	const pointerBefore = await pointer();
	const frontmost: Array<string | undefined> = [];
	const running = probe({
		command: ["/usr/bin/env", `${ARM_ENV}=${arm}`, "CRUST_TEST=1", binary],
		cwd: "/",
		match: DONE_LINE,
		timeoutMs: budgetMs,
	});
	// Sampled while the app runs. A read never activates; it only names the front app.
	for (let i = 0; i < 3; i++) {
		const captured = await captureFrontmost();
		frontmost.push(captured?.name);
		await Bun.sleep(300);
	}
	const run = await running;
	const pointerAfter = await pointer();
	await clearSurvivors(binary);
	return {
		run,
		answers: parseAnswers(run.stdout),
		frontmost,
		pointerBefore,
		pointerAfter,
		wallMs: Math.round(performance.now() - started),
	};
}
