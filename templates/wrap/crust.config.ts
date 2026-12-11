import type { CrustConfig } from "crust";

export default {
	app: { id: "app.crust.{{package}}", name: "{{name_text}}", version: "0.1.0"{{icon_line}} },
	// No dev.url: the bridge serves public/ itself. `crust dev` works with no Vite, no
	// bundler, and no frontend build step. The chrome page is local; the wrapped origin
	// only ever loads inside the surface below it.
	windows: [{ label: "main", url: "/", width: 1100, height: 720, title: "{{name_text}}" }],
	// An origin, never a path: the load check compares origins, so a path here would
	// authorise nothing. The wrapped page keeps its own path in the URL the page opens.
	//
	// Offline, `"self"` is the app's own origin, the bridge serves the embedded bundle
	// from it, so the surface loads `/site/index.html` relative to it and no port is fixed.
	// Remote mode names the wrapped origin instead. `--site` adds `spaFallback` beside the
	// origins: the entry document a client-side route the crawl never saw is answered with.
	browser: { origins: ["{{origin}}"]{{browser_tail}} },
	// The actions below are derived from public/*.js at scaffold time, so the grant is
	// exactly what the page calls, no more, no less. Declaring any capability turns the
	// bridge deny-by-default and a grant is checked per command, so a hand-kept list is a
	// built app that refuses its own surface at runtime. A new call needs no edit here.
	security: {
		capabilities: [
{{capabilities}}
		],
		grants: { main: [{{grant_names}}] },
	},
} satisfies CrustConfig;