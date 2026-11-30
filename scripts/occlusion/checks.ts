/** Shared assertion helpers plus arms A and B; the two restore paths live in `checks/restore.ts`. */
import { asAnswer, byTag, text, type Failure } from "./answers.ts";
import type { Launch } from "./proof.ts";
import {
	APP_NAME,
	ARM_B_TTL_MS,
	BINARY_NAME,
	PROGRESS_MIN,
	STALL_MAX,
	WINDOW_LABEL,
} from "./constants.ts";
import type { Verdict } from "../e2e-harness.ts";

export type AnswerMap = ReturnType<typeof byTag>;
export const raw = (map: AnswerMap, tag: string): any => map.get(tag);
export const value = (map: AnswerMap, tag: string): any => asAnswer(map.get(tag))?.value;
export const frames = (sample: any): number => Number(sample?.frames ?? -1);
export const beats = (sample: any): number => Number(sample?.beats ?? -1);
export const failure = (answer: any): Failure | undefined => answer as Failure | undefined;

/**
 * A never-composited view never calls WebKit's snapshot completion handler, so the capture
 * answers `handler-error` after its own 5000 ms deadline instead of `no-picture`. Both spellings
 * name the same composited fact at read time: there is no composited picture.
 */
export function restored(answer: any): boolean {
	const shape = failure(answer);
	const message = text(shape?.message);
	return (
		(shape?.code === "no-picture" && message.includes("never composited")) ||
		(shape?.code === "handler-error" && message.includes("no composited picture"))
	);
}

/** A command may reject at the bridge (`bad-request`) or resolve to a typed failure. */
export function codeOf(answer: any): unknown {
	const rejected = failure(answer);
	if (rejected?.how === "rejected") return rejected.code;
	return failure(asAnswer(answer)?.value)?.code;
}

/** The frontmost name is the bundle's executable, not its display name. */
function ours(name: string | undefined): boolean {
	const lower = (name ?? "").toLowerCase();
	return lower.includes(APP_NAME.toLowerCase()) || lower.includes(BINARY_NAME.toLowerCase());
}

function clean(launch: Launch): string {
	const names = launch.frontmost.filter((name) => name !== undefined) as string[];
	const fronted = names.some(ours);
	// The pointer numbers are an observation, not a verdict. Two reads seconds apart always
	// differ when the owner uses the Mac, and the harness only calls CGEventGetLocation.
	return (
		`frontmost=[${names.join(" | ")}] pointer ${launch.pointerBefore}->${launch.pointerAfter}` +
		` (read-only; ambient movement not asserted)${fronted ? " APP FRONTED" : ""}`
	);
}

/**
 * The harness only reads the pointer; it never synthesizes input. Pointer drift between launches
 * is the human's own and is reported, never called a defect. The assertion is that no launch
 * fronted the app, sampled three times while it ran.
 */
export function neverFronted(verdict: Verdict, launch: Launch, name: string): void {
	const names = launch.frontmost as Array<string | undefined>;
	const fronted = names.some(ours);
	verdict.check(`${name} never fronted`, !fronted, clean(launch));
}

export function checkArmA(verdict: Verdict, launch: Launch): void {
	const map = byTag(launch.answers);
	const sample = raw(map, "A.sample");
	const focus = raw(map, "A.focus");
	const loaded = map.has("A.sample") && map.has("A.focus") && map.has("done");
	if (
		!verdict.check(
			"A observed",
			loaded,
			`${launch.answers.length} answers, sample=${text(sample)}`,
		)
	)
		return;
	verdict.check(
		"A no-hold stalls",
		frames(sample) <= STALL_MAX && beats(sample) > 0,
		`frames=${frames(sample)} beats=${beats(sample)} in ${sample.ms}ms; ` +
			`stalled frames <= ${STALL_MAX}, beats > 0 proves the page was alive`,
	);
	verdict.check("A not active", focus?.focus === false, `document.hasFocus()=${focus?.focus}`);
	neverFronted(verdict, launch, "A");
}

export function checkArmB(verdict: Verdict, launch: Launch): boolean {
	const map = byTag(launch.answers);
	const hold = value(map, "B.hold");
	const sample = raw(map, "B.sample");
	const focus = raw(map, "B.focus");
	const loaded = map.has("B.hold") && map.has("B.sample") && map.has("done");
	if (
		!verdict.check("B observed", loaded, `${launch.answers.length} answers, hold=${text(hold)}`)
	)
		return false;
	verdict.check(
		"B hold accepted",
		hold?.ok === true && hold.label === WINDOW_LABEL && hold.ttlMs === ARM_B_TTL_MS,
		`hold=${text(hold)}`,
	);
	verdict.check(
		"B hold progresses",
		frames(sample) >= PROGRESS_MIN && beats(sample) > 0,
		`frames=${frames(sample)} beats=${beats(sample)} in ${sample.ms}ms; ` +
			`progress needs >= ${PROGRESS_MIN} frames`,
	);
	verdict.check("B not active", focus?.focus === false, `document.hasFocus()=${focus?.focus}`);
	neverFronted(verdict, launch, "B");
	return true;
}
