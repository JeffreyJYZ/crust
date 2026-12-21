# Lane 8 report: docs-a8

Audited files (9/9 inspected):

- site/app/docs/reference/config-plugins/page.mdx - inspected
- site/app/docs/reference/config-rules/page.mdx - inspected
- site/app/docs/reference/config/page.mdx - inspected
- site/app/docs/reference/errors/page.mdx - inspected
- site/app/docs/reference/parity/page.mdx - inspected
- site/app/docs/reference/platforms/page.mdx - inspected
- site/app/docs/start/files/page.mdx - inspected
- site/app/docs/start/first-app/page.mdx - inspected
- site/app/docs/start/install/page.mdx - inspected

Could not verify: live CLI help for every flag (checked targeted source instead); parity "same/via Bun" counts beyond total row count.

## Findings

### F1 - parity page undercounts plugin and total rows

- Severity: medium
- File: site/app/docs/reference/parity/page.mdx:126,132
- Claim: "via Bun, 7 rows", "partial, 1 row", "absent, 1 row", "accepted difference, 1 row", "module only, 0 rows", "total, 59 rows, in three tables: 8 core, 35 plugin and 16 framework-guarantee rows"
- Actual: `bun run check:parity` reports 60 rows. Counting the rendered tables gives 8 core + 36 plugin + 16 framework-guarantee = 60. The plugin table has 36 entries (Dialog through Language), not 35.
- Impact: the summary contradicts the checker that guards the page; a reader auditing counts hits a mismatch.
- Suggested fix: change "35 plugin" to "36 plugin" and "total, 59 rows" to "total, 60 rows".

### F2 - plain scaffold file count wrong

- Severity: low
- File: site/app/docs/start/files/page.mdx:59 and site/app/docs/start/first-app/page.mdx:16
- Claim: "eight files" for the plain scaffold.
- Actual: `templates/default/` holds 7 files: crust.config.ts, main.ts, package.json, gitignore, public/index.html, public/style.css, public/app.js.
- Impact: readers expect a file that is not scaffolded.
- Suggested fix: change "eight files" to "seven files" in both pages.

### F3 - errors page omits `lock-timeout` code

- Severity: low
- File: site/app/docs/reference/errors/page.mdx:7-22 (Codes table)
- Claim: the codes table is the complete set.
- Actual: `src/bridge/errors.ts` defines CrustErrorCode including `"lock-timeout"`, mapped to HTTP 429. The table omits it.
- Impact: a caller branching on `error.code` has no documented entry for lock-timeout.
- Suggested fix: add a row for `lock-timeout` (HTTP 429, lock not acquired within the timeout).

### F4 - parity page measured version stale label

- Severity: info
- File: site/app/docs/reference/parity/page.mdx:7
- Claim: "Measured 2026-11-15 against the tree at v0.1.21".
- Actual: current release is 0.2.64; the measurement note names an old tree. Not necessarily wrong (it records when measured), but could confuse.
- Suggested fix: leave as measurement provenance, or update the note to the current measured tree if re-verified.

## Coverage notes

- config page defaults verified against src/config and src/cli/build (width 1100, height 760, activate "first", testing activation "on-demand", minimumSystemVersion "13.0", logging defaults, security capabilities empty allows all, fs scope unset, shell allow unset deny all) - match.
- config-plugins page pty/browser/preview sections match validate-features.ts keys.
- config-rules page port hashing matches preferredPortFor (FNV-1a, 45000 + hash%4000, 20 attempts then bind 0); validateConfig lists all issues; strict unknown keys for shell/pty/sidecar/updater confirmed.
- errors page status mapping matches src/bridge/errors.ts STATUS and failure-status.ts CONDITION except the missing lock-timeout row.
- platforms page install commands not re-verified against live package managers.
- install page version strings 0.2.64 match package.json.