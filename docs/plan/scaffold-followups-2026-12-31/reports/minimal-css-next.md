# Report: minimal CSS for Next and plain templates

Files changed:
- templates/next/app/globals.css
- templates/default/public/style.css

Replaced each 117-line token/card stylesheet with the canonical minimal stylesheet (tabs, 4 wide), plus a minimal `.answer.bad { color: #b00020; }` rule. Markup files (page.tsx, about/page.tsx, layout.tsx, index.html, app.js) left unchanged: no inline style objects present; class names, IDs, aria-live and behavior retained. `.card`, `.lede`, `.ok` remain in markup with no rules as allowed. `.link` styling retained via canonical rule.