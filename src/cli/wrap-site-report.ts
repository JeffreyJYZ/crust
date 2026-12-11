/**
 * The `--site` report: one table, always printed on success, and no skip left unnamed.
 *
 * The labels are the plan's own: pages written with their skip reasons, assets written with their
 * bytes, then every skip by URL, every external host, and every cap that bit. A run that wrote
 * nothing never reaches this file; `crawlSite` refuses first.
 */

/** Why a candidate page was not written. */
export type SkipReason =
	| "external"
	| "depth"
	| "cap"
	| "bytes"
	| "non-html"
	| "error";

/** One page the crawl considered and did not write, named by URL where it has one. */
export interface PageSkip {
	/** The page's URL, or the link's URL for an external host. */
	url: string;
	reason: SkipReason;
	/** The status, content type, cap or message behind the reason. */
	detail?: string;
}

/** What a crawl did, in the shapes the report and the tests both read. */
export interface SiteReport {
	/** Pages written. */
	pages: number;
	/** Assets written across every page. */
	assets: number;
	/** Bytes written, documents and assets together. */
	bytes: number;
	/** Every page or link not written, one entry each, in discovery order. */
	skipped: PageSkip[];
	/** Every external host reached by a link, sorted and unique. */
	externalHosts: string[];
}

/** The reason words, in the plan's order. */
const REASONS: readonly SkipReason[] = [
	"external",
	"depth",
	"cap",
	"bytes",
	"non-html",
	"error",
];

/** One count per page skip reason, external excluded because a link is not a page. */
function pageCounts(report: SiteReport): Record<SkipReason, number> {
	const counts = Object.fromEntries(REASONS.map((reason) => [reason, 0])) as Record<
		SkipReason,
		number
	>;
	for (const skip of report.skipped) counts[skip.reason]++;
	return counts;
}

/** The report an entry-level refusal names, so a failure says what the crawl saw. */
export function refusalSummary(report: SiteReport): string {
	const counts = pageCounts(report);
	const named = report.skipped
		.slice(0, 5)
		.map((skip) => `${skip.url} (${skip.reason})`)
		.join(", ");
	const more = report.skipped.length > 5 ? `, and ${report.skipped.length - 5} more` : "";
	return (
		`0 pages were written (depth ${counts.depth}, cap ${counts.cap}, bytes ${counts.bytes}, ` +
		`non-html ${counts["non-html"]}, error ${counts.error})` +
		(named.length > 0 ? `: ${named}${more}` : "")
	);
}

/**
 * The report table, one line per fact. `skipped` repeats for each skip so every URL is named, and
 * an external host gets its own line because the plan asks for it by name rather than in a count.
 */
export function formatSiteReport(report: SiteReport): string[] {
	const counts = pageCounts(report);
	const skippedPages = report.skipped.length - counts.external;
	const reasons = REASONS.slice(1)
		.map((reason) => `${reason} ${counts[reason]}`)
		.join(", ");
	const lines = [
		`pages     ${report.pages} written, ${skippedPages} skipped (${reasons})`,
		`assets    ${report.assets} written, ${report.bytes} bytes`,
	];
	for (const skip of report.skipped) {
		const detail = skip.detail === undefined ? "" : `, ${skip.detail}`;
		lines.push(`skipped   ${skip.url} (${skip.reason}${detail})`);
	}
	if (report.externalHosts.length > 0) {
		lines.push(`external  ${report.externalHosts.join(", ")}`);
	}
	return lines;
}
