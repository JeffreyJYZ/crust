/**
 * The two probe pages and the placement flag, split out so the probe file stays under the line cap.
 * Every band is opaque and distinct, so the decoder's colour count names what was on screen: four
 * bands for the first page, eight for the one loaded after the move.
 */

/** Four opaque bands plus a paint flag: two timer hops, because an occluded view never fires rAF. */
export const PAGE = `<!doctype html><meta charset="utf-8"><title>space probe</title>
<style>html,body{margin:0;height:100%;overflow:hidden}i{display:block;height:25%}</style>
<i style="background:#e11d48"></i><i style="background:#2563eb"></i>
<i style="background:#16a34a"></i><i style="background:#f59e0b"></i>
<script>setTimeout(() => setTimeout(() => fetch("/ready"), 0), 0)</script>`;

/**
 * A second page with eight distinct bands. It is loaded AFTER the move, so a picture of it proves
 * a fresh paint rather than a bitmap WebKit retained from the Space the window used to be on.
 */
export const REPAINT = `<!doctype html><meta charset="utf-8"><title>space repaint</title>
<style>html,body{margin:0;height:100%;overflow:hidden}i{display:block;height:12.5%}</style>
<i style="background:#7c3aed"></i><i style="background:#0891b2"></i>
<i style="background:#ca8a04"></i><i style="background:#be123c"></i>
<i style="background:#4d7c0f"></i><i style="background:#c026d3"></i>
<i style="background:#0f766e"></i><i style="background:#b45309"></i>
<script>setTimeout(() => setTimeout(() => fetch("/repainted"), 0), 0)</script>`;

/**
 * Where the window is built. Off-display is the default. `--onscreen` places it at (80, 80) on the
 * real desktop, which is the only way to tell "it painted" from "it never had to composite": it is
 * borderless, never ordered in front of the human's work, never activated, and the move is what the
 * run measures. This is the same placement `probe-capture-window-state.ts`'s onscreen state uses.
 */
export function onScreen(): boolean {
	return process.argv.includes("--onscreen");
}
