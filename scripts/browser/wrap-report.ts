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
		visible?: boolean;
		insets?: { top?: number };
		[key: string]: unknown;
	};
	answer?: { ok?: boolean; message?: string; url?: string };
	header?: number;
}

export interface Phase {
	tabs: Array<{ name: string; active: boolean }>;
	state: string;
	address: string;
	addressTitle: string;
	/** Whether the address row still carries a refusal marker at that moment. */
	refused: boolean;
	header: number;
	popupHidden: boolean;
	popupText: string;
}

/** One tab's controls as the driver found them: the tab itself and its close control, apart. */
export interface TabStructure {
	name: string;
	tabTag: string;
	tabFocusable: boolean;
	/** A close control nested inside the tab, which is the invalid shape this proof rejects. */
	nested: boolean;
	closeName: string;
	closeTag: string;
	closeFocusable: boolean;
	closeSibling: boolean;
}

export interface Report {
	records: Recorded[];
	phases: Record<string, Phase>;
	/** The call index each step started at, so an update can be read as "after the banner". */
	marks: Record<string, number>;
	structure: TabStructure[];
	newTabButtons: number;
	newTabName: string;
	newTabFocusable: boolean;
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
