# Wrap lane audit report

## Files audited

- `templates/wrap/gitignore`
- `templates/wrap/.github/workflows/release.yml` (new)
- `templates/wrap/public/app.js`
- `templates/wrap/public/notice.js`
- `templates/wrap/public/index.html`
- `templates/wrap/public/style.css`
- `templates/wrap/main.ts`
- `templates/wrap/crust.config.ts`
- `templates/wrap/package.json`
- `site/app/docs/guides/wrap/page.mdx`

## Defects found

- `gitignore` missing `.crust/` and lacked a trailing newline.
- `templates/wrap` shipped no `.github/workflows/release.yml` while every other scaffold does.
- `crust.config.ts` and `package.json` lacked a trailing newline.
- `style.css` body font used the `font:` shorthand spanning multiple lines.
- Docs `What it writes` table omitted the release workflow row and `.crust/` in the `.gitignore` row.

## Fixes applied

- Added `.crust/` to `gitignore` in the standard order and ensured trailing newline.
- Copied `templates/default/.github/workflows/release.yml` verbatim to `templates/wrap/.github/workflows/release.yml`.
- Added trailing newline to `crust.config.ts` and `package.json`.
- Replaced the body `font:` shorthand with `font-size`, `line-height` and `font-family` declarations (computed styles unchanged).
- Updated the docs table: `.gitignore` row now lists `.crust/`, plus a new row for `.github/workflows/release.yml`.

## Unverified

- Visual rendering of the wrap chrome was not re-rendered; coordinator should render dark/light screenshots to confirm the font shorthand change is visually identical.
- The release workflow was copied verbatim from default and not executed in CI; coordinator should confirm `crust init` for wrap copies it (note: `release-scaffold.test.ts` TEMPLATES list does not yet include "wrap", so the coordinator may need to add it).