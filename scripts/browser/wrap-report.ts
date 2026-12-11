/**
 * The report the page posts, and how the runner reads it back off the app's stdout. Its own file so
 * the assertions and the launch each import a shape rather than restating it.
 */

export interface Recorded {
	plugin: string;
	command: string;
	args: {
		label?: string;
		url?: string;
		title?: string;
		visible?: boolean;
		insets?: { top?: number };
		[key: string]: unknown;
	};
	answer?: { ok?: boolean; message?: string; url?: string; name?: string };
	header?: number;
}

/** What the chrome showed at one step: the bar, the notice row and the controls beside them. */
export interface Phase {
	/** The bar's label, which the config's app name sets. */
	title: string;
	/** The bar's own height in points: the traffic-light height, 28. */
	bar: number;
	/** The header's full height: the bar plus the notice row while it is showing. */
	header: number;
	noticeHidden: boolean;
	noticeText: string;
	/** The Open control's own visible state, so "no button without a URL" is a fact. */
	openHidden: boolean;
	/** Every `role="tab"` in the document: the removed strip must leave none. */
	tabs: number;
	/** Every visible button outside the notice row: the removed chrome must leave none. */
	controls: number;
}

export interface Report {
	records: Recorded[];
	phases: Record<string, Phase>;
	/** The call index each step started at, so an update can be read as "after the notice". */
	marks: Record<string, number>;
	openerBeforeClick: number;
	error: string | null;
}

/** The page's report line, or undefined when the driver never posted one. */
export function reportOf(stdout: string): Report | undefined {
	const line = stdout
		.split("\n")
		.map((entry) => entry.trim())
		.find((entry) => /^page\s+report\s+\{/.test(entry));
	if (line === undefined) return undefined;
	const at = line.indexOf("report ") + "report ".length;
	try {
		return JSON.parse(line.slice(at)) as Report;
	} catch {
		return undefined;
	}
}
