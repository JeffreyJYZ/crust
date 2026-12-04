/**
 * The six defects the page's first real run found, each asserted as the fact that fixes it. Kept
 * apart from the call-sequence checks so neither file carries two unrelated sets of rules, and so a
 * failure names the thing a person would notice — a missing control, a surface 33 points too high,
 * a red border with no sentence left.
 */

import type { Verdict } from "../e2e-harness.ts";
import type { Report } from "./wrap-report.ts";
import { WRAPPED_URL } from "./wrap-template.ts";

/** What the chrome must show, given the report the page posted. */
export function checkChrome(verdict: Verdict, report: Report | undefined): void {
	const records = report?.records ?? [];
	const phases = report?.phases ?? {};
	const boot = phases.boot;
	const base = boot?.header ?? 0;
	const first = records.find(
		(record) => record.plugin === "browser" && record.command === "open",
	);

	// 1. A visible control, named for a screen reader, reachable from the keyboard.
	const buttons = report?.newTabButtons ?? 0;
	verdict.check(
		"new tab control",
		buttons === 1 &&
			report?.newTabName === "New tab" &&
			report?.newTabFocusable === true &&
			(phases.second?.tabs.length ?? 0) === 2,
		`${buttons} control(s) named New tab; accessible name "${report?.newTabName ?? ""}", ` +
			`keyboard reachable ${report?.newTabFocusable}; pressing it gave ` +
			`${phases.second?.tabs.length ?? "?"} tabs`,
	);

	// 2. The first surface is placed at the header a person sees when it appears.
	verdict.check(
		"first open placed",
		first !== undefined && first.args.insets?.top === first.header && first.header === base,
		first === undefined
			? "no open recorded"
			: `open ${first.args.label} insets.top=${first.args.insets?.top}, ` +
					`header at that call ${first.header}, header when the surface appears ${base}`,
	);

	// 3. A refusal is forgotten by an edit, a successful navigation, a switch and a close.
	const navigated = phases.navigated;
	const empty = phases.empty;
	const reopened = phases.reopened;
	verdict.check(
		"refusal forgotten",
		navigated !== undefined &&
			navigated.addressTitle === "" &&
			!navigated.refused &&
			empty !== undefined &&
			empty.addressTitle === "" &&
			!empty.refused &&
			reopened !== undefined &&
			reopened.addressTitle === "" &&
			!reopened.refused &&
			reopened.state === WRAPPED_URL,
		`after a successful navigate title "${navigated?.addressTitle ?? "?"}"; ` +
			`after the last close title "${empty?.addressTitle ?? "?"}"; ` +
			`in the fresh tab title "${reopened?.addressTitle ?? "?"}" state ` +
			`"${reopened?.state ?? ""}"`,
	);

	// 4. The sentence outlives the state poll for as long as the marker does.
	const poll = phases.refusedAfterPoll;
	verdict.check(
		"refusal sentence survives",
		(poll?.state ?? "").includes("other.test") &&
			(poll?.addressTitle ?? "").includes("other.test") &&
			poll?.address === WRAPPED_URL,
		`after the poll: address ${poll?.address}, title "${poll?.addressTitle ?? ""}", ` +
			`status "${poll?.state ?? ""}"`,
	);

	// 7. A focused field keeps what the person is typing across a state read.
	const typed = phases.addressTyped;
	verdict.check(
		"address keeps typed text",
		typed !== undefined && typed.address === "typed-text",
		typed === undefined
			? "no typed phase"
			: `after a state read while editing: address "${typed.address}"`,
	);

	// 8. Committing ends the edit, and the next state read paints the real URL again.
	const committed = phases.addressCommitted;
	verdict.check(
		"address follows after commit",
		committed !== undefined && committed.address === WRAPPED_URL,
		committed === undefined
			? "no committed phase"
			: `after Enter and a state read: address "${committed.address}"`,
	);

	// 5. The tab and its close control are siblings, each a button with its own name.
	const rows = report?.structure ?? [];
	const distinct = new Set(rows.map((row) => row.name)).size === rows.length;
	verdict.check(
		"tab and close are siblings",
		rows.length === 2 &&
			distinct &&
			rows.every(
				(row) =>
					row.tabTag === "BUTTON" &&
					row.tabFocusable &&
					!row.nested &&
					row.closeTag === "BUTTON" &&
					row.closeFocusable &&
					row.closeSibling &&
					row.closeName === `Close ${row.name}`,
			),
		`${rows.length} tab(s): ` +
			rows
				.map(
					(row) =>
						`"${row.name}" ${row.tabTag} focusable=${row.tabFocusable} nested=${row.nested}` +
						`, close "${row.closeName}" ${row.closeTag} ` +
						`sibling=${row.closeSibling} focusable=${row.closeFocusable}`,
				)
				.join("; "),
	);

	// 6. A banner row re-applies insets by itself, and every inset matches the header it measured.
	const withInsets = records.filter(
		(record): record is typeof record & { header: number } =>
			typeof record.args.insets?.top === "number" && typeof record.header === "number",
	);
	const exact = withInsets.length > 0 && withInsets.every((r) => r.args.insets?.top === r.header);
	const shown = withInsets.some((r) => r.header === phases.popup?.header && r.header > base);
	const hidden = withInsets.some((r) => r.header === phases.opened?.header && r.header === base);
	verdict.check(
		"banner insets",
		exact && shown && hidden && (phases.popup?.header ?? 0) > (phases.opened?.header ?? 0),
		`${withInsets.length} inset call(s), each equal to its own header: ${exact}; ` +
			`banner up header ${phases.popup?.header} with an update at it: ${shown}; ` +
			`banner down header ${phases.opened?.header} with an update back at ${base}: ${hidden}`,
	);
}
