/** Parse the backend's `  occlusion <tag> <json>` lines into one tag-to-answer map. */
import { REPORT_PREFIX } from "./constants.ts";

export interface Answer {
	tag: string;
	value: unknown;
	raw: string;
}

/** One line per report; a JSON parse failure is kept as a raw string so a check can name it. */
export function parseAnswers(stdout: string): Answer[] {
	const answers: Answer[] = [];
	for (const line of stdout.split("\n")) {
		if (!line.includes(REPORT_PREFIX.trim())) continue;
		const at = line.indexOf(REPORT_PREFIX.trim());
		const body = line.slice(at + REPORT_PREFIX.trim().length).trim();
		const split = body.indexOf(" ");
		if (split === -1) continue;
		const tag = body.slice(0, split);
		const json = body.slice(split + 1);
		let value: unknown = json;
		try {
			value = JSON.parse(json);
		} catch {
			// Kept raw: a check that expected an object fails with the text beside it.
		}
		answers.push({ tag, value, raw: line.trim() });
	}
	return answers;
}

export function byTag(answers: Answer[]): Map<string, unknown> {
	return new Map(answers.map((answer) => [answer.tag, answer.value]));
}

export interface Resolved {
	how: "resolved";
	value: any;
}

/** A page answer is either `{how:"resolved", value}` or a rejection with a code and message. */
export function asAnswer(value: unknown): Resolved | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	const shaped = value as Record<string, unknown>;
	if (shaped.how !== "resolved") return undefined;
	return { how: "resolved", value: shaped.value };
}

export interface Failure {
	how: "rejected";
	code?: unknown;
	message?: unknown;
}

export function asFailure(value: unknown): Failure | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	const shaped = value as Record<string, unknown>;
	if (shaped.how !== "rejected") return undefined;
	return { how: "rejected", code: shaped.code, message: shaped.message };
}

export function text(value: unknown): string {
	return typeof value === "string" ? value : JSON.stringify(value);
}
