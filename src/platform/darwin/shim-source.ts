/**
 * The AppKit shim, as one compilation unit assembled from parts. It must stay one unit: the parts share statics (`panel_paths`, `panel_sheet_panel`, the sheet block) and carry no `#include` at all, every Objective-C symbol is a hand-written `extern`, which is what lets TinyCC compile it with no SDK, so the order below is load-bearing, not layout.
 * The order is this explicit list of text imports, not a filename sort: `SHIM_PARTS.join("\n")`
 * below is the only concatenation order the compiler sees. Part names describe their contents,
 * so a rename cannot silently reorder link-critical declarations. `arity.test.ts` path-sorts
 * every C file only to extract function arities by name; that map is order-independent.
 */
import prelude from "./shim/prelude.c" with { type: "text" };
import sends from "./shim/sends.c" with { type: "text" };
import webview from "./shim/webview.c" with { type: "text" };
import window from "./shim/window.c" with { type: "text" };
import app from "./shim/app.c" with { type: "text" };
import menu from "./shim/menu.c" with { type: "text" };
import menuReadback from "./shim/menu-readback.c" with { type: "text" };
import panels from "./shim/panels.c" with { type: "text" };
import sheetBlock from "./shim/sheet_block.c" with { type: "text" };
import openPanel from "./shim/open_panel.c" with { type: "text" };
import savePanel from "./shim/save_panel.c" with { type: "text" };
import sheetResult from "./shim/sheet_result.c" with { type: "text" };
import windowState from "./shim/window_state.c" with { type: "text" };
import windowChrome from "./shim/window_chrome.c" with { type: "text" };
import windowMaterial from "./shim/window_material.c" with { type: "text" };
import contentWorld from "./shim/content_world.c" with { type: "text" };

/** The parts, in the only order that compiles. */
export const SHIM_PARTS = [
	prelude,
	sends,
	webview,
	window,
	app,
	menu,
	menuReadback,
	panels,
	sheetBlock,
	openPanel,
	savePanel,
	sheetResult,
	windowState,
	windowChrome,
	windowMaterial,
	contentWorld,
] as const;

/**
 * The whole unit. Joined with a newline because every part ends at a line boundary
 * and a missing separator would weld two declarations together.
 */
export const shimSource = SHIM_PARTS.join("\n");

/** Repo-relative paths, in the same order, for the doctor's on-disk and embedded checks. */
export const SHIM_PART_PATHS = [
	"src/platform/darwin/shim/prelude.c",
	"src/platform/darwin/shim/sends.c",
	"src/platform/darwin/shim/webview.c",
	"src/platform/darwin/shim/window.c",
	"src/platform/darwin/shim/app.c",
	"src/platform/darwin/shim/menu.c",
	"src/platform/darwin/shim/menu-readback.c",
	"src/platform/darwin/shim/panels.c",
	"src/platform/darwin/shim/sheet_block.c",
	"src/platform/darwin/shim/open_panel.c",
	"src/platform/darwin/shim/save_panel.c",
	"src/platform/darwin/shim/sheet_result.c",
	"src/platform/darwin/shim/window_state.c",
	"src/platform/darwin/shim/window_chrome.c",
	"src/platform/darwin/shim/window_material.c",
	"src/platform/darwin/shim/content_world.c",
] as const;

/** The same list as bare file names, for callers that already know the directory. */
export const SHIM_PART_NAMES = SHIM_PART_PATHS.map((path) => path.slice(path.lastIndexOf("/") + 1));
