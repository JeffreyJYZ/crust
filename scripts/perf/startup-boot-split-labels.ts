/**
 * The boot chains and segment labels for `startup-boot-split.ts`: which marks bound each
 * segment in each arm, and who owns the work immediately before each mark. Ownership is
 * keyed by the arriving mark because the shipped fixture's floating `main()` interleaves
 * with `startApp`'s fallback bridge start and plugin mount: in wall order the mount marks
 * land before `entryRan` while the mount finishes after the windows open, so consecutive
 * chain pairs are not execution segments. Pair overrides cover the two executed pairs
 * whose arriving mark alone would mislabel the segment. Split out so the row and totals
 * logic stays under the line cap; this file is data only.
 */
import type { BootOwner } from "./startup-boot-split.ts";

export interface SegmentLabel {
	label: string;
	owner: BootOwner;
}

/** Shipped arm chain: the compiled fixture records `entryFirstLine` before its snapshot. */
export const SHIPPED_CHAIN = [
	"processStart",
	"entryFirstLine",
	"conditionsDone",
	"entryRan",
	"fixtureRegistered",
	"bridgeReady",
	"appKitPreflightStart",
	"appKitPreflightDone",
	"nsAppLoadReturned",
	"appKitStarted",
	"platformStarted",
	"launchBegun",
	"windowsOpened",
	"pluginMountEntered",
	"corePluginsImported",
	"featurePluginsBuilt",
	"dataPluginsBuilt",
	"nativePluginsBuilt",
	"nativeHandlersRegistered",
	"mountsJoinDeferred",
	"readyEvent",
	"runReturned",
	"occlusionDisabled",
	"occlusionDone",
	"windowOffActiveSpace",
	"spaceWakeDone",
	"reportAt",
] as const;

/** Dev arm chain: the driver snapshots, imports the runtime, then the fixture entry runs. */
export const DEV_CHAIN = [
	"processStart",
	"firstLine",
	"conditionsDone",
	"runtimeImported",
	"entryFirstLine",
	"entryRan",
	"fixtureRegistered",
	"bridgeReady",
	"appKitPreflightStart",
	"appKitPreflightDone",
	"nsAppLoadReturned",
	"appKitStarted",
	"platformStarted",
	"launchBegun",
	"windowsOpened",
	"pluginMountEntered",
	"corePluginsImported",
	"featurePluginsBuilt",
	"dataPluginsBuilt",
	"nativePluginsBuilt",
	"nativeHandlersRegistered",
	"mountsJoinDeferred",
	"readyEvent",
	"runReturned",
	"occlusionDisabled",
	"occlusionDone",
	"windowOffActiveSpace",
	"spaceWakeDone",
	"reportAt",
] as const;

/** Owner of the work immediately before each mark, by arriving mark. */
export const ARRIVING: Readonly<Record<string, SegmentLabel>> = {
	entryFirstLine: {
		label: "startup, wrapper imports, runtime evaluation and pre-entry",
		owner: "mixed",
	},
	firstLine: { label: "driver startup", owner: "mixed" },
	pluginMountEntered: {
		label: "fallback bridge start and mount entry, snapshot in flight",
		owner: "mixed",
	},
	corePluginsImported: { label: "core plugin import and first yield", owner: "crust" },
	featurePluginsBuilt: { label: "feature plugin build", owner: "crust" },
	dataPluginsBuilt: { label: "shell, sidecar and data plugin build", owner: "crust" },
	bridgeReady: { label: "mount build, snapshot tail and run entry", owner: "mixed" },
	conditionsDone: { label: "conditions snapshot", owner: "fixture" },
	runtimeImported: { label: "runtime module evaluation", owner: "crust" },
	entryRan: { label: "fixture main body", owner: "fixture" },
	fixtureRegistered: { label: "fixture plugin registration", owner: "fixture" },
	appKitPreflightStart: { label: "logger and shim bind", owner: "crust" },
	appKitPreflightDone: { label: "selector preflight", owner: "crust" },
	nsAppLoadReturned: { label: "NSApplicationLoad", owner: "crust" },
	appKitStarted: { label: "sharedApplication and policy", owner: "crust" },
	platformStarted: { label: "run loop mode, dock icon and launch report", owner: "crust" },
	mountsJoinDeferred: { label: "mount join deferred by probe experiment", owner: "crust" },
	launchBegun: { label: "launch pump start", owner: "crust" },
	windowsOpened: { label: "window creation and navigation", owner: "crust" },
	nativePluginsBuilt: { label: "platform plugin build finish", owner: "crust" },
	nativeHandlersRegistered: {
		label: "plugin selection and handler registration",
		owner: "crust",
	},
	readyEvent: { label: "ready emit", owner: "crust" },
	runReturned: { label: "run return tail", owner: "crust" },
	occlusionDisabled: { label: "occlusion disable", owner: "fixture" },
	occlusionDone: { label: "occlusion disable tail", owner: "fixture" },
	windowOffActiveSpace: { label: "off-space wake", owner: "fixture" },
	spaceWakeDone: { label: "off-space wake tail", owner: "fixture" },
	reportAt: { label: "wait for first frame report", owner: "mixed" },
};

/**
 * Executed pairs whose arriving mark alone mislabels the segment: the sequential
 * fixture-to-bridge segment is pure crust, and the segment ending at the snapshot
 * mark in the shipped race interleaves the mount build with the snapshot tail.
 */
export const PAIR_OVERRIDES: Readonly<Record<string, SegmentLabel>> = {
	"fixtureRegistered->bridgeReady": { label: "bridge install and handler table", owner: "crust" },
	"windowsOpened->pluginMountEntered": { label: "plugin mount module import", owner: "crust" },
	"dataPluginsBuilt->conditionsDone": { label: "mount build and snapshot tail", owner: "mixed" },
};
