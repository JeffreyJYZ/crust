/**
 * What the wrap-page run asserts, given the report the page posted. Kept apart from the launch so
 * the proof reads as its facts: every check names the calls and the chrome it read, so a failure
 * says what the page did rather than that a boolean was false.
 */

import type { Verdict } from "../e2e-harness.ts";
import { POPUP_URL } from "./wrap-driver.ts";
import type { Report } from "./wrap-report.ts";
import { APP_NAME, WRAPPED_URL } from "./wrap-template.ts";

/** Every assertion the page's own report can answer. */
export function checkReport(verdict: Verdict, report: Report | undefined): void {
	const records = report?.records ?? [];
	const phases = report?.phases ?? {};
	const marks = report?.marks ?? {};
	const of = (plugin: string, command: string) =>
		records.filter((record) => record.plugin === plugin && record.command === command);

	verdict.check(
		"report",
		report !== undefined && report.error === null,
		report === undefined
			? "the app printed no page report"
			: (report.error ?? `${records.length} calls recorded`),
	);

	const opens = of("browser", "open");
	const first = opens[0];
	const boot = phases.boot;
	verdict.check(
		"one surface",
		opens.length === 1 &&
			first?.args.label === "main" &&
			first?.args.url === WRAPPED_URL &&
			!records.some((record) => record.plugin === "browser" && record.command === "close"),
		`${opens.length} open(s)` +
			(opens.length > 0 ? `: ${opens.map((one) => one.args.label + " " + one.args.url).join(", ")}` : ""),
	);
	verdict.check(
		"first insets",
		first !== undefined &&
			first.args.insets?.top === first.header &&
			first.header === 28 &&
			!("bounds" in first.args),
		first === undefined
			? "no open recorded"
			: `insets.top=${first.args.insets?.top}, header at open=${first.header}, ` +
					`bounds ${"bounds" in first.args ? "present" : "absent"}`,
	);

	verdict.check(
		"bar is 28 points, config name",
		boot !== undefined && boot.bar === 28 && boot.header === 28 && boot.title === APP_NAME,
		boot === undefined
			? "no boot phase"
			: `bar ${boot.bar}pt, header ${boot.header}pt, label "${boot.title}"`,
	);
	verdict.check(
		"no browser chrome",
		boot !== undefined && boot.tabs === 0 && boot.controls === 0,
		boot === undefined
			? "no boot phase"
			: `${boot.tabs} tab(s), ${boot.controls} visible control(s) outside the notice row`,
	);
	verdict.check(
		"history from the keyboard",
		of("browser", "back").length === 1 &&
			of("browser", "forward").length === 1 &&
			of("browser", "back")[0]?.args.label === "main" &&
			of("browser", "forward")[0]?.args.label === "main" &&
			phases.back !== undefined &&
			phases.forward !== undefined,
		`back ×${of("browser", "back").length}, forward ×${of("browser", "forward").length}`,
	);

	const popup = phases.popup;
	verdict.check(
		"notice names host",
		popup !== undefined &&
			!popup.noticeHidden &&
			popup.noticeText.includes("news.test") &&
			!popup.openHidden &&
			report?.openerBeforeClick === 0,
		popup === undefined
			? "no popup phase"
			: `notice "${popup.noticeText}" hidden=${popup.noticeHidden}; ` +
					`Open hidden=${popup.openHidden}; opener calls before the click: ${report?.openerBeforeClick}`,
	);
	const popupInsets = records
		.slice(marks.popup ?? Number.MAX_SAFE_INTEGER)
		.some((record) => record.command === "update" && record.args.insets?.top === popup?.header);
	verdict.check(
		"notice grows the header and the surface follows",
		popup !== undefined &&
			boot !== undefined &&
			popup.header > boot.header &&
			popupInsets &&
			popup.bar === boot.bar,
		`header ${boot?.header}pt → ${popup?.header}pt with an update at it: ${popupInsets}`,
	);
	const openerCalls = of("opener", "openUrl");
	const opened = phases.opened;
	verdict.check(
		"notice opener",
		openerCalls.length === 1 &&
			openerCalls[0]?.args.url === POPUP_URL &&
			opened?.noticeHidden === true &&
			opened.header === 28,
		`opener.openUrl ×${openerCalls.length}` +
			(openerCalls[0] ? ` → ${String(openerCalls[0].args.url)}` : "") +
			`; notice hidden after: ${opened?.noticeHidden}; header ${opened?.header}pt`,
	);
	verdict.check(
		"an already-opened popup shows nothing",
		phases.handed !== undefined && phases.handed.noticeHidden === true,
		phases.handed === undefined
			? "no handed phase"
			: `notice hidden=${phases.handed.noticeHidden}, "${phases.handed.noticeText}"`,
	);

	const reloads = records
		.slice(marks.reload ?? Number.MAX_SAFE_INTEGER)
		.filter((record) => record.plugin === "browser" && record.command === "navigate");
	verdict.check(
		"reload re-issues the load",
		reloads.length === 1 && reloads[0]?.args.url === WRAPPED_URL,
		`${reloads.length} navigate(s) after the shortcut` +
			(reloads[0] ? `: ${String(reloads[0].args.url)}` : ""),
	);
	const closes = of("window", "close");
	verdict.check(
		"close ends the app",
		closes.length === 1 && closes[0]?.args.label === "main",
		`window.close ×${closes.length}` +
			(closes[0] ? `: ${String(closes[0].args.label)}` : ""),
	);
	const titled = of("window", "setTitle");
	verdict.check(
		"window title follows the page",
		titled.length > 0 &&
			titled.every((record) => record.args.label === "main") &&
			typeof titled.at(-1)?.args.title === "string",
		`${titled.length} setTitle call(s)` +
			(titled.at(-1) ? `, last "${String(titled.at(-1)?.args.title)}"` : ""),
	);
}
