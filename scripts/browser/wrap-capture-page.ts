/**
 * The page the capture run loads inside the surface: a real document, served locally, so the frame
 * shows a bar over content rather than a bar over a failed load. It is deliberately plain, because
 * the design being judged is the chrome and the surface's own content must not compete with it.
 */

/** The document served at the capture origin's root. */
export function capturePageHtml(title: string): string {
	return `<!doctype html>
<html>
	<head>
		<meta charset="utf-8" />
		<title>${title}</title>
		<style>
			:root { color-scheme: dark light; }
			body {
				margin: 0;
				padding: 40px 48px;
				background: #fbfbfd;
				color: #1d1d1f;
				font: 16px/1.6 -apple-system, BlinkMacSystemFont, system-ui, sans-serif;
			}
			@media (prefers-color-scheme: dark) {
				body { background: #1b1b1d; color: #e8e8ed; }
				a { color: #7ab7ff; }
			}
			h1 { font-size: 28px; line-height: 1.2; margin: 0 0 12px; }
			p { max-width: 46em; margin: 0 0 14px; }
			nav { margin-top: 28px; font-size: 14px; }
			a { color: #0066cc; }
		</style>
	</head>
	<body>
		<h1>${title}</h1>
		<p>
			A real page, served locally, inside the wrapped app's surface. The bar above it is the
			whole chrome: one 28-point title, one hairline, and the page fills the rest.
		</p>
		<p>
			Nothing between the bar and this text: no tabs, no address field, no padding frame, no
			card. The same window renders in light and dark from the same tokens.
		</p>
		<nav><a href="/second">A same-origin link</a></nav>
	</body>
</html>
`;
}

/** The second document, so a capture can prove navigation stays inside the one surface. */
export function secondPageHtml(title: string): string {
	return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head>
<body style="margin:0;padding:40px 48px;font:16px/1.6 -apple-system,system-ui,sans-serif">
<h1>${title}</h1><p>The surface navigated, and the chrome never changed.</p>
</body></html>`;
}
