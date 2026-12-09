/**
 * The pump A/B driver's refusals and segment definitions, kept pure so a test can
 * prove them without launching anything. Every refusal here returns one named
 * line; the driver throws it and exits 2 with no verdict, the way the startup
 * budget refuses an unpainted run.
 *
 * Launch paths this driver can hit, enumerated: it launches only the compiled
 * app arm (`measureArm("app")` starts the fixture binary directly). That
 * fixture runs `app.run()`, which pumps in `beginLaunch`, then creates its
 * window through `openWindows` (or the reopen twin) into
 * `DarwinPlatform.createWindow`, the only release site. The raw shim paths a
 * reader knows from elsewhere are not reachable here: the offscreen capture
 * subject builds webview and window raw, loads, then pumps, and the testing
 * live harness pumps, then builds raw and loads, neither calling
 * `createWindow`. Both put `webviewCreated` before `windowNewEntered`, so the
 * platform order below refuses them by name if the fixture ever changes to
 * one. A windowless launch has no window or load marks and refuses as
 * missing. A reopen is the same `createWindow` path again, and each launch
 * is a fresh process, so the first window is the release window.
 */
export interface PumpCell {
	name: string;
	defer: boolean;
	fast: boolean;
}

/**
 * Marks a sample must carry before any segment or verdict reads it: every
 * endpoint the kept segments subtract, plus `firstPumpEntered` for the
 * release verdict. A stale prebuilt shim loads on stubs and leaves these
 * absent; refusing by name is the only honest reading of that sample.
 */
export const REQUIRED_MARKS = [
	"appLoadDone",
	"firstPumpEntered",
	"windowNewEntered",
	"windowCreated",
	"webviewCreated",
	"loadRequestEntered",
	"loadRequestBuilt",
	"loadRequestIssued",
	"firstFrameReportReceived",
] as const;

/**
 * The `createWindow` path's mark order, pump excluded: app load finishes,
 * the window is newed and created, its webview is built, the load is entered,
 * built and issued inside C, and the page reports its first frame last. The
 * dial moves only `firstPumpEntered` inside this chain, never the chain.
 */
export const PLATFORM_ORDER = [
	"appLoadDone",
	"windowNewEntered",
	"windowCreated",
	"webviewCreated",
	"loadRequestEntered",
	"loadRequestBuilt",
	"loadRequestIssued",
	"firstFrameReportReceived",
] as const;

/**
 * Segments whose endpoints mean the same event in every cell. The two pump
 * segments are dropped: `firstPumpEntered` to `windowNewEntered` is negative
 * by construction in defer cells, and `appLoadDone` to `firstPumpEntered`
 * spans window creation and load in defer cells but not in control, because
 * the pump position is the treatment itself.
 */
export const SEGMENTS: readonly (readonly [string, string])[] = [
	["windowNewEntered", "windowCreated"],
	["windowCreated", "loadRequestIssued"],
	["appLoadDone", "loadRequestIssued"],
	["loadRequestIssued", "firstFrameReportReceived"],
];

/** The printed reason the dropped segments are absent, beside the numbers they would take. */
export const SEGMENT_HEADER =
	"segments: windowNewEntered->windowCreated, windowCreated->loadRequestIssued, " +
	"appLoadDone->loadRequestIssued, loadRequestIssued->firstFrameReportReceived; " +
	"dropped appLoadDone->firstPumpEntered and firstPumpEntered->windowNewEntered " +
	"because the pump position is the treatment: the second is negative by construction " +
	"in defer cells and the first spans different work across cells";

export interface NativeMarkedSample {
	nativeMarks?: Record<string, number>;
}

/** One segment in ms, or undefined when an endpoint mark is absent. */
export function segmentMs(
	sample: NativeMarkedSample,
	from: string,
	to: string,
): number | undefined {
	const marks = sample.nativeMarks;
	if (marks === undefined || marks[from] === undefined || marks[to] === undefined) {
		return undefined;
	}
	return (marks[to] - marks[from]) / 1_000_000;
}

/** Whether the first pump tick entered after the load was issued. */
export function firstPumpAfterLoad(sample: NativeMarkedSample): boolean {
	const marks = sample.nativeMarks;
	if (marks === undefined) return false;
	const pump = marks.firstPumpEntered;
	const load = marks.loadRequestIssued;
	return pump !== undefined && load !== undefined && pump > load;
}

/**
 * Refuse one sample that cannot enter its cell, or undefined when it can.
 * Missing marks name themselves; a defer sample whose pump beat the load
 * names the fallback, whether it fired before the first window (the
 * `openWindows` await outlasting 100 ms) or anywhere before the load issued;
 * a sample off the platform order names the two marks that prove the path
 * was not `createWindow`'s.
 */
export function validateSample(
	cell: Pick<PumpCell, "name" | "defer">,
	sample: NativeMarkedSample,
	where: string,
): string | undefined {
	const marks = sample.nativeMarks;
	if (marks === undefined) {
		return (
			`startup-pump-ab: REFUSED ${where} cell=${cell.name}: missing native marks ` +
			`(${REQUIRED_MARKS.join(", ")}): nativeMarks absent, so no mark order or segment ` +
			"can be read; a stale prebuilt shim is the usual cause"
		);
	}
	const missing = REQUIRED_MARKS.filter(
		(name) => marks[name] === undefined || !Number.isFinite(marks[name]),
	);
	if (missing.length > 0) {
		return (
			`startup-pump-ab: REFUSED ${where} cell=${cell.name}: missing native mark(s) ` +
			`${missing.join(", ")}: the sample cannot be pooled or segmented, and a p50 over ` +
			"the surviving subset would be a verdict about the wrong set"
		);
	}
	for (const [index, name] of PLATFORM_ORDER.entries()) {
		const previous = PLATFORM_ORDER[index - 1];
		if (previous === undefined) continue;
		if ((marks[name] ?? 0) <= (marks[previous] ?? 0)) {
			return (
				`startup-pump-ab: REFUSED ${where} cell=${cell.name}: mark order ` +
				`${previous} !< ${name} is not the platform createWindow path ` +
				"(webview before window, or a raw shim window): the release site was never " +
				"reached, so this sample cannot prove a defer or control pump"
			);
		}
	}
	const pump = marks.firstPumpEntered ?? 0;
	const load = marks.loadRequestIssued ?? 0;
	if (cell.defer) {
		if (pump > load) return undefined;
		if (pump < (marks.windowNewEntered ?? 0)) {
			return (
				`startup-pump-ab: REFUSED ${where} cell=${cell.name}: fallback release before ` +
				"the first window: firstPumpEntered precedes windowNewEntered, so the 100 ms " +
				"fallback fired while openWindows awaited, not the load-path release; " +
				"pooling it would count a fallback launch as a deferred one"
			);
		}
		return (
			`startup-pump-ab: REFUSED ${where} cell=${cell.name}: fallback release: ` +
			"firstPumpEntered is not after loadRequestIssued, so the first tick did not come " +
			"from the load path release in createWindow"
		);
	}
	const windowNew = marks.windowNewEntered ?? 0;
	const appLoadDone = marks.appLoadDone ?? 0;
	if (pump > appLoadDone && pump < windowNew) return undefined;
	return (
		`startup-pump-ab: REFUSED ${where} cell=${cell.name}: control pump order ` +
		"expected appLoadDone < firstPumpEntered < windowNewEntered, " +
		`got firstPumpEntered=${pump} against appLoadDone=${appLoadDone} ` +
		`and windowNewEntered=${windowNew}: this launch did not run the control pump`
	);
}

/**
 * Refusal for a launch that wrote no sample at its env-named path. A wrong-stamp
 * write is named, never read as absence; a runner with no Aqua session fails
 * earlier with an exited-code error, not here.
 */
export function missingSampleRefusal(
	where: string,
	cellName: string,
	detail: { expectedPath: string; wrongStampPaths: readonly string[] },
): string {
	const expected = detail.expectedPath.split("/").at(-1);
	const found = detail.wrongStampPaths.map((path) => path.split("/").at(-1)).join(", ");
	const why =
		found === ""
			? "the launch exited but wrote no sample file, so the fixture never reached its write or CRUST_STARTUP_OUT named a path it did not use"
			: `detected sample(s) written during this launch under a different stamp: ${found}: the env-named path and the written name disagree, so no sample from this launch can be pooled`;
	return `startup-pump-ab: REFUSED ${where} cell=${cellName}: launch produced no sample: nothing was written at ${detail.expectedPath} (expected ${expected}); ${why}`;
}
