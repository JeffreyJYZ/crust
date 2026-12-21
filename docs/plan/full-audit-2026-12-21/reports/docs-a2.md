# Lane 2 docs audit (docs-a2)

Scope: nine files listed for Lane 2. Read-only against source; no source, docs or site files edited. Current release checked against `package.json` version `0.2.64`.

## Coverage

| file | inspected | notes |
| --- | --- | --- |
| site/app/docs/guides/database/page.mdx | yes | verified against `src/plugins/database*.ts` |
| site/app/docs/guides/dev/page.mdx | yes | verified against `src/cli/dev.ts`, `src/cli/ignore.ts`, `src/cli/dev/single.ts` |
| site/app/docs/guides/dialogs/page.mdx | yes | verified against `src/plugins/dialog.ts`, `src/plugins/dialog-filters.ts`, `src/platform/darwin/panel-status.ts` |
| site/app/docs/guides/dock/page.mdx | yes | verified against `src/plugins/dock.ts`, `src/platform/darwin/shim/dock.c` |
| site/app/docs/guides/downloads/page.mdx | yes | verified against `src/plugins/downloads.ts`, `src/plugins/downloads-queue.ts`, `src/runtime-plugins-darwin-set.ts` |
| site/app/docs/guides/extensions/page.mdx | yes | verified against `src/extensions/load.ts`, `src/config/validate-extensions.ts`, `src/extensions/define.ts`, `package.json` exports |
| site/app/docs/guides/files/page.mdx | yes | verified against `src/plugins/fs.ts`, `src/plugins/fs-scope.ts` |
| site/app/docs/guides/find-in-page/page.mdx | yes | verified against `src/plugins/findinpage.ts` |
| site/app/docs/guides/frontend/page.mdx | yes | checked pending audit edit; template file count verified |

## Findings

### 1. database name rule says one dot, source allows several

- Severity: low
- File: `site/app/docs/guides/database/page.mdx:46`
- Claim: "A name carries letters, digits, `_`, `-` and one `.`"
- Actual: `src/plugins/database-name.ts:20-21,55-60` defines `NAME = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/`, so a name may contain more than one dot. Only the first character is restricted and `..` walks are refused separately.
- Impact: a reader or test author may reject a valid multi-dot name, or assume the runtime enforces a single dot.
- Suggested fix: change "one `.`" to "letters, digits, `_`, `-` and `.` (the suffix is added when missing)".

### 2. extensions page overstates `crust/plugin` pending barrel

- Severity: low
- File: `site/app/docs/guides/extensions/page.mdx:19`
- Claim: "A barrel re-export from `crust/plugin` is still pending, so use these two subpaths rather than expecting the symbols there."
- Actual: `package.json:16` exports `./plugin` to `src/plugins/index.ts`, and `src/plugins/barrel-core.ts:8-23` already re-exports `definePlugin`. Only `defineExtension` is absent from that barrel; it is available from `crust/extension` (`package.json:17`).
- Impact: readers are told `definePlugin` is unavailable from `crust/plugin` when it is available.
- Suggested fix: state that `crust/plugin` exports `definePlugin`, while `defineExtension` still comes from `crust/extension`.

### 3. find-in-page `clear` accepts an optional window label

- Severity: low
- File: `site/app/docs/guides/find-in-page/page.mdx:9-14`
- Claim: command table lists `clear` with arguments `none`.
- Actual: `src/plugins/findinpage.ts:128,171-181` defines `clear(args: FindArgs | undefined)` and reads an optional non-empty `label`, passing it to `native.clear(label)`.
- Impact: a page that needs to clear a named window's find indicator has no documented argument.
- Suggested fix: list `clear` arguments as `none | { label? }`.

## Not found / not applicable

- No other factual mismatches found in the nine assigned files against the inspected source.
- `dev`, `dialogs`, `dock`, `downloads`, `files`, and `frontend` pages matched their source and templates. `frontend` pending template-count edit (seven to eight files) is consistent with `templates/react` including `.github/workflows/release.yml`.
- Unverified items: native adapter behaviour not exercised here (macOS-only sheets, dock progress bar installation, WKDownloadDelegate sink timing) because no GUI probe was run; docs claims for those rest on source and tests rather than a live run.
- No em dash used in this report. No source or docs files modified.