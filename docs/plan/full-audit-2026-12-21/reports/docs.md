# Lane 1: docs audit report

Scope: every page under `site/app/docs/**` plus `README.md`. Read-only on product source. Verified against current `main` (0.2.64) and live CLI/config behavior.

## Summary

Site builds (`bun run site:build` PASS) and internal links resolve (`bun run check:links` PASS, 71 routes). `bun run skill:check` PASS. Two concrete documentation defects found, both under-counting scaffolded files because the `.github/workflows/release.yml` (and `.gitignore`) that `crust init` writes were not counted. No stale version pins, broken internal links, or CLI/config mismatches were found in the sampled pages beyond those.

## Findings

### 1. Plain scaffold file count is wrong

- Severity: medium
- Location: `site/app/docs/start/first-app/page.mdx:16`
- Claim/expectation: "seven files; the bridge serves `public/` itself"
- Actual: `crust init my-app` (no flags) writes 8 files: `crust.config.ts`, `main.ts`, `package.json`, `public/app.js`, `public/index.html`, `public/style.css`, `.gitignore`, `.github/workflows/release.yml` (verified by running `bun src/cli/index.ts init plain` in a scratch dir and listing with `fd --hidden --no-ignore`).
- Impact: a reader counting scaffolded files finds one more than documented; the release workflow file is easy to miss.
- Suggested fix: change "seven files" to "eight files" (or drop the count).

### 2. React scaffold file list omits the release workflow

- Severity: low
- Location: `site/app/docs/guides/frontend/page.mdx` (the `--react` row/file list)
- Claim/expectation: lists `package.json`, `vite.config.ts`, `crust.config.ts`, `index.html`, `src/main.tsx`, `main.ts` and `.gitignore` (7 entries).
- Actual: `crust init my-app --react` writes 8 files: the same 7 plus `.github/workflows/release.yml` (verified by running with `--react` and `fd --hidden --no-ignore`).
- Impact: the release workflow that ships with every scaffold is undocumented.
- Suggested fix: add `.github/workflows/release.yml` to the enumerated list.

## Verification coverage

Inspected: full CLI help (`crust --help` and per-command `--help`), `src/cli/index.ts` dispatch (hidden `crust runtime`, `crust perf`), config schema/types (`src/config/types.ts`, `validate-activate.ts`, `validate-single-instance.ts`, `types-testing.ts`), install/config/plugins/platforms/limits/errors/activation docs, `site:build`, `check:links`, `skill:check`, and live `crust init` for plain and `--react`. Not exhaustively read every one of the 72 doc pages; focused on CLI/config/platform/version claims and cross-references. No source or docs files were modified. No em dash introduced.