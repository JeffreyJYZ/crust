/**
 * What the wrap-page run asserts, given the report the page posted. Kept apart from the launch so
 * the proof reads as its facts: every check names the calls and the chrome text it read, so a
 * failure says what the page did rather than that a boolean was false.
 */

import type { Verdict } from "../e2e-harness.ts";
import { POPUP_URL } from "./wrap-driver.ts";
import type { Report } from "./wrap-report.ts";
import { checkChrome } from "./wrap-assert-chrome.ts";
import { WRAPPED_URL } from "./wrap-template.ts";

/** Every assertion the page's own report can answer. */
export function checkReport(verdict: Verdict, report: Report | undefined): void {
	const records = report?.records ?? [];
	const phases = report?.phases ?? {};
	const of = (command: string) =>
		records.filter((record) => record.plugin === "browser" && record.command === command);
	const indexed = (command: string) =>
		records
			.map((record, index) => ({ record, index }))
			.filter(({ record }) => record.plugin === "browser" && record.command === command);
	const opens = of("open");
	const closes = indexed("close");
	const updates = indexed("update").filter(
		({ record }) => typeof record.args.visible === "boolean",
	);
	const first = opens[0];
	const second = opens[1];
	const openIndex = second ? records.indexOf(second) : -1;

	verdict.check(
		"report",
		report !== undefined && report.error === null,
		report === undefined
			? "the app printed no page report"
			: (report.error ?? `${records.length} calls recorded`),
	);
	verdict.check(
		"first insets",
		first !== undefined && first.args.insets?.top === first.header && !("bounds" in first.args),
		first === undefined
			? "no open recorded"
			: `open ${first.args.label} insets.top=${first.args.insets?.top} ` +
					`header at open=${first.header}, ` +
					`bounds ${"bounds" in first.args ? "present" : "absent"}`,
	);
	verdict.check(
		"second label",
		second !== undefined &&
			second.args.label === "tab-2" &&
			first !== undefined &&
			second.args.label !== first.args.label &&
			second.args.url === WRAPPED_URL,
		second === undefined
			? "no second open recorded"
			: `open ${second.args.label} url=${second.args.url}`,
	);
	const hideFirst = updates.find(
		({ record, index }) =>
			index > openIndex && record.args.label === "tab-1" && record.args.visible === false,
	);
	verdict.check(
		"first hidden",
		hideFirst !== undefined,
		hideFirst === undefined
			? "tab-1 was never hidden after the second open"
			: `update tab-1 visible:false at call ${hideFirst.index}`,
	);
	const switchHide = updates[1];
	const switchShow = updates[2];
	verdict.check(
		"switch back",
		switchHide !== undefined &&
			switchHide.record.args.label === "tab-2" &&
			switchHide.record.args.visible === false &&
			switchShow !== undefined &&
			switchShow.record.args.label === "tab-1" &&
			switchShow.record.args.visible === true &&
			!records
				.slice(openIndex + 1, switchShow.index)
				.some((record) => record.command === "open"),
		switchHide === undefined || switchShow === undefined
			? "the switch made no visible updates"
			: `${switchHide.record.args.label}→false then ${switchShow.record.args.label}→true, ` +
					"0 opens between",
	);
	const closed = closes[0];
	const nextVisible = closed ? updates.find(({ index }) => index > closed.index) : undefined;
	const afterClose = closed ? records.slice(closed.index + 1) : [];
	verdict.check(
		"close neighbour",
		closed !== undefined &&
			closed.record.args.label === "tab-1" &&
			nextVisible !== undefined &&
			nextVisible.record.args.label === "tab-2" &&
			nextVisible.record.args.visible === true &&
			!afterClose.some((record) => record.args.label === "tab-1"),
		closed === undefined
			? "no close recorded"
			: `close ${closed.record.args.label} → show ` +
					`${nextVisible?.record.args.label ?? "nothing"}; tab-1 calls after close: ` +
					`${afterClose.filter((record) => record.args.label === "tab-1").length}`,
	);
	const navigate = records.filter((record) => record.command === "navigate").at(-1);
	const polled = phases.refusedAfterPoll;
	const lastTab2 = records
		.filter((record) => record.command === "state" && record.args.label === "tab-2")
		.at(-1);
	verdict.check(
		"origin refused",
		navigate?.answer?.ok === false &&
			String(navigate.answer.message).includes("browser.origins") &&
			String(navigate.answer.message).includes("other.test") &&
			(phases.refused?.addressTitle ?? "").includes("other.test") &&
			polled?.address === WRAPPED_URL &&
			lastTab2?.answer?.url === WRAPPED_URL,
		navigate === undefined
			? "no navigate recorded"
			: `refused "${navigate.answer?.message}"; address after poll ${polled?.address}`,
	);
	const popup = phases.popup;
	verdict.check(
		"banner names host",
		popup?.popupHidden === false &&
			(popup.popupText ?? "").includes("news.test") &&
			report?.openerBeforeClick === 0,
		popup === undefined
			? "no popup phase"
			: `banner "${popup.popupText}" visible=${!popup.popupHidden}; ` +
					`opener calls before the click: ${report?.openerBeforeClick}`,
	);
	const openerCalls = records.filter(
		(record) => record.plugin === "opener" && record.command === "openUrl",
	);
	verdict.check(
		"banner opener",
		openerCalls.length === 1 &&
			openerCalls[0]?.args.url === POPUP_URL &&
			phases.opened?.popupHidden === true,
		`opener.openUrl ×${openerCalls.length}` +
			(openerCalls[0] ? ` → ${String(openerCalls[0].args.url)}` : "") +
			`; banner hidden after: ${phases.opened?.popupHidden}`,
	);
	verdict.check(
		"close last",
		phases.empty?.tabs.length === 0 && (phases.empty.state ?? "").includes("no tab open"),
		`${phases.empty?.tabs.length ?? "?"} tab(s); state "${phases.empty?.state ?? ""}"`,
	);
	const third = opens[2];
	const reopened = phases.reopened;
	verdict.check(
		"reopen after empty",
		reopened?.tabs.length === 1 &&
			reopened.tabs[0]?.active === true &&
			third?.args.label === "tab-3" &&
			third.args.insets?.top === third.header &&
			opens.map((record) => record.args.label).join(",") === "tab-1,tab-2,tab-3",
		reopened === undefined
			? "no reopen phase"
			: `strip ${reopened.tabs.length}, label ${third?.args.label}, ` +
					`labels ${opens.map((record) => record.args.label).join(",")}; ` +
					`${report?.newTabButtons} control(s) named New tab`,
	);
	const bootHeader = phases.boot?.header;
	const corrected = records.some(
		(record) => record.command === "update" && record.args.insets?.top === bootHeader,
	);
	verdict.check(
		"insets re-applied",
		first !== undefined && (bootHeader === first.header || corrected),
		`header at open ${first?.header}, after the first tab ${bootHeader}; ` +
			`insets update with the grown height: ${corrected}`,
	);
	checkChrome(verdict, report);
}
