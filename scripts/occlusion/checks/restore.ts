/** The two independent restore proofs: explicit release (C) and TTL expiry (D). */
import { byTag, text } from "../answers.ts";
import { beats, codeOf, failure, frames, neverFronted, raw, restored, value } from "../checks.ts";
import { C_TTL_MS, D_TTL_MS, PROGRESS_MIN_C, STALL_MAX, WINDOW_LABEL } from "../constants.ts";
import type { Launch } from "../proof.ts";
import type { Verdict } from "../../e2e-harness.ts";

function observed(verdict: Verdict, launch: Launch, name: string, needed: string[]): boolean {
	const map = byTag(launch.answers);
	const missing = needed.filter((tag) => !map.has(tag));
	return verdict.check(
		`${name} observed`,
		missing.length === 0 && map.has("done"),
		`missing ${missing.join(",") || "none"}; ${launch.answers.length} answers`,
	);
}

function progress(verdict: Verdict, name: string, sample: any): void {
	verdict.check(
		`${name} hold progresses`,
		frames(sample) >= PROGRESS_MIN_C,
		`frames=${frames(sample)} beats=${beats(sample)} in ${sample.ms}ms; needs >= ${PROGRESS_MIN_C}`,
	);
}

function stalled(verdict: Verdict, name: string, sample: any): void {
	verdict.check(
		`${name} restores rAF`,
		frames(sample) <= STALL_MAX,
		`frames=${frames(sample)} beats=${beats(sample)} in ${sample.ms}ms; stall <= ${STALL_MAX}`,
	);
}

export function checkArmC(verdict: Verdict, launch: Launch): boolean {
	const map = byTag(launch.answers);
	if (
		!observed(verdict, launch, "C", [
			"C.hold",
			"C.focus",
			"C.during",
			"C.duplicate",
			"C.badttl",
			"C.ghost",
			"C.release",
			"C.afterRelease",
			"C.shotAfterRelease",
		])
	)
		return false;
	const held = value(map, "C.hold");
	verdict.check(
		"C hold accepted",
		held?.ok === true && held.label === WINDOW_LABEL && held.ttlMs === C_TTL_MS,
		`hold=${text(held)}`,
	);
	progress(verdict, "C", raw(map, "C.during"));
	verdict.check(
		"C duplicate label",
		codeOf(raw(map, "C.duplicate")) === "duplicate-label",
		`answer=${text(raw(map, "C.duplicate"))}`,
	);
	verdict.check(
		"C bad ttl",
		codeOf(raw(map, "C.badttl")) === "bad-request",
		`answer=${text(raw(map, "C.badttl"))}`,
	);
	verdict.check(
		"C unknown release",
		codeOf(raw(map, "C.ghost")) === "not-found",
		`answer=${text(raw(map, "C.ghost"))}`,
	);
	const release = value(map, "C.release");
	verdict.check(
		"C release ok",
		release?.ok === true && release.released === true,
		`release=${text(release)}`,
	);
	stalled(verdict, "C release", raw(map, "C.afterRelease"));
	verdict.check(
		"C composited restored after release",
		restored(value(map, "C.shotAfterRelease")),
		`capture=${text(value(map, "C.shotAfterRelease"))}`,
	);
	verdict.check(
		"C not active",
		raw(map, "C.focus")?.focus === false,
		`focus=${text(raw(map, "C.focus"))}`,
	);
	neverFronted(verdict, launch, "C");
	return true;
}

export function checkArmD(verdict: Verdict, launch: Launch): boolean {
	const map = byTag(launch.answers);
	if (
		!observed(verdict, launch, "D", [
			"D.hold",
			"D.focus",
			"D.during",
			"D.expired",
			"D.afterExpiry",
			"D.shotAfterExpiry",
		])
	)
		return false;
	const held = value(map, "D.hold");
	verdict.check(
		"D hold accepted",
		held?.ok === true && held.label === WINDOW_LABEL && held.ttlMs === D_TTL_MS,
		`hold=${text(held)}`,
	);
	progress(verdict, "D", raw(map, "D.during"));
	const expired = failure(value(map, "D.expired"));
	verdict.check(
		"D expiry refused release",
		expired?.code === "not-found" && text(expired?.message).includes("expired"),
		`answer=${text(value(map, "D.expired"))}`,
	);
	stalled(verdict, "D ttl", raw(map, "D.afterExpiry"));
	verdict.check(
		"D composited restored after ttl",
		restored(value(map, "D.shotAfterExpiry")),
		`capture=${text(value(map, "D.shotAfterExpiry"))}`,
	);
	verdict.check(
		"D not active",
		raw(map, "D.focus")?.focus === false,
		`focus=${text(raw(map, "D.focus"))}`,
	);
	neverFronted(verdict, launch, "D");
	return true;
}
