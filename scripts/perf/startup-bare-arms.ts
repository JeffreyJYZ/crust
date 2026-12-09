/** The AppKit floor probe's page and cumulative arms, kept apart from the driver. */

export const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>crust bare probe</title></head>
<body><script>requestAnimationFrame(function(){document.title="DONE";});</script></body></html>`;

/** Diagnostic: title set synchronously proves the document loaded without rAF. */
export const PAGE_SYNC = `<!doctype html><html><head><meta charset="utf-8"><title>crust bare probe</title></head>
<body><script>document.title="DONE";</script></body></html>`;

export interface Arm {
	flags: number;
	bridge: boolean;
	load: "html" | "url";
	/** Start the bridge only after first paint: the regression demonstration. */
	after?: boolean;
	/** Start it after window creation but before the document request. */
	deferBeforeLoad?: boolean;
}

/**
 * Flags are cumulative: 1 fresh pool, 2 content-world scripts, 4 config flag,
 * 8 crust-net scheme handler, 16 crust's regular activation policy, 32 the
 * launch finish plus a main menu before the raise. The floor is bare-inline;
 * every later arm is a delta over it, and bare-launch is the honest floor
 * because a window ordered before the launch finish is not a real app's window.
 */
export const ARMS: Record<string, Arm> = {
	"bare-sync": { flags: 0, bridge: false, load: "html" },
	"bare-inline": { flags: 0, bridge: false, load: "html" },
	"bare-launch": { flags: 32, bridge: false, load: "html" },
	"bare-activation": { flags: 16, bridge: false, load: "html" },
	// Crust's WKWebViewConfiguration has no flags beyond stock; control row.
	"bare-config": { flags: 16, bridge: false, load: "html" },
	"bare-scripts": { flags: 18, bridge: false, load: "html" },
	"bare-scheme": { flags: 26, bridge: false, load: "html" },
	"bare-pool": { flags: 27, bridge: false, load: "html" },
	"bare-bridge": { flags: 0, bridge: true, load: "html" },
	"bare-http": { flags: 8, bridge: true, load: "url" },
	/** Same flags and bridge as bare-http, inline document: isolates navigation. */
	"bare-http-control": { flags: 8, bridge: true, load: "html" },
	"bare-no-bridge": { flags: 0, bridge: false, load: "url" },
	"bare-deferred": { flags: 0, bridge: false, load: "html", after: true },
	"bare-deferred-load": { flags: 0, bridge: false, load: "html", deferBeforeLoad: true },
	/**
	 * The budget's intermediate arms, same launch finish and menu as bare-launch.
	 * webview-only is bare-launch under its chain name: the floor already creates
	 * the WKWebView and paints the inline page, so floor to webview-only prices
	 * that construction with the harness held identical. bridge-static adds only
	 * the bridge serving PAGE over localhost, no injected scripts (flag 2 off).
	 * bridge-primed adds only crust's configuration over bridge-static: flag 2
	 * (both user scripts the bare driver passes) and flag 8 (the primed crust-net
	 * scheme handler), same bridge URL load of the same PAGE.
	 */
	"webview-only": { flags: 32, bridge: false, load: "html" },
	"bridge-static": { flags: 32, bridge: true, load: "url" },
	"bridge-primed": { flags: 42, bridge: true, load: "url" },
};
