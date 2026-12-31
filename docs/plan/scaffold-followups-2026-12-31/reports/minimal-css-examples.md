# Report: minimal CSS for hello and vite examples

Files changed:
- `examples/hello/public/style.css`
- `examples/vite/src/style.css`

Applied the canonical minimal stylesheet from `minimal-css-shared.md` to both scaffold pages. Removed dark-mode token blocks, `prefers-color-scheme`, card/panel borders and shadows, and uppercase eyebrow styling. Kept `.answers` and page-specific classes used by markup/JS (`.answer.bad`, `.lede`, `#out`). No markup, JS, IDs, aria-live or behavior changed; templates untouched.