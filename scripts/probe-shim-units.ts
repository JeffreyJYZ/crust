#!/usr/bin/env bun
/**
 * One line per native unit that runs before the first window: which route it took
 * (prebuilt library or TinyCC) and how long loading it cost. The main shim is
 * loaded first, as it is at launch, so a later unit's number is not the cost of
 * loading AppKit for the first time.
 *
 *   bun scripts/probe-shim-units.ts
 */
import { performance } from "node:perf_hooks";
import { shim } from "../src/platform/darwin/index.ts";
import { shimOrigin } from "../src/platform/darwin/shim-loader.ts";
import { unitOrigins } from "../src/platform/darwin/native-unit.ts";
import { menuUnit } from "../src/platform/darwin/menu-ffi.ts";
import { statusBar } from "../src/platform/darwin/status-bar-ffi.ts";
import { findUnit } from "../src/platform/darwin/find-unit.ts";
import { navigationUnit } from "../src/platform/darwin/navigation-unit.ts";
import { mediaCaptureUnit } from "../src/platform/darwin/media-capture-ffi.ts";
import { networkUnit } from "../src/platform/darwin/network-ffi.ts";
import { deepLinkUnit } from "../src/platform/darwin/deep-link-unit.ts";
import { unit as crashUnit } from "../src/platform/darwin/crash.ts";

const units = [
	["menu", menuUnit],
	["status-bar", statusBar],
	["find", findUnit],
	["navigation", navigationUnit],
	["media-capture", mediaCaptureUnit],
	["network", networkUnit],
	["deep-link", deepLinkUnit],
	["crash", crashUnit],
] as const;

shim();
const rows: Array<Record<string, unknown>> = [{ unit: "main", ...shimOrigin() }];

for (const [name, load] of units) {
	const started = performance.now();
	load();
	const wall = performance.now() - started;
	const recorded = unitOrigins()[name];
	rows.push({ unit: name, wallMs: Number(wall.toFixed(3)), ...recorded });
}

for (const row of rows) console.log(JSON.stringify(row));
