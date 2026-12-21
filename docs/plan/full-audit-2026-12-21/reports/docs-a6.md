# Lane 6 report: docs-a6

Scope: nine assigned files under site/app/docs. Read-only audit against current source (release 0.2.64). No source or docs edited.

## Coverage

| file | inspected |
| --- | --- |
| site/app/docs/guides/typed-ipc/page.mdx | yes |
| site/app/docs/guides/updater/page.mdx | yes |
| site/app/docs/guides/window-state/page.mdx | yes |
| site/app/docs/guides/window/page.mdx | yes |
| site/app/docs/guides/wrap-site/page.mdx | yes |
| site/app/docs/guides/wrap/page.mdx | yes |
| site/app/docs/layout.tsx | yes |
| site/app/docs/limits/page.mdx | yes |
| site/app/docs/reference/api-app/page.mdx | yes |

## Findings

### F1: updater config answer omits `allowUnsigned`

Severity: medium

File: site/app/docs/guides/updater/page.mdx:20

Claim: `updater.config` answers `{ endpoint, pubkey, autoCheck, allowFileUrl }`.

Actual evidence: src/plugins/updater.ts:83-91 returns `endpoint`, `pubkey`, `autoCheck`, `allowFileUrl` and `allowUnsigned`. Config validator also accepts `allowUnsigned` (src/config/validate-updater.ts:4-9).

Impact: a page reading `updater.config` to pre-check which refusal applies cannot tell whether the app opted into digest-only updates, so it cannot distinguish `invalid-arguments` for a missing key from an unsigned opt-in.

Suggested fix: update the documented answer object to `{ endpoint, pubkey, autoCheck, allowFileUrl, allowUnsigned }`.

### F2: logging mirror-default contradiction

Severity: medium

File: site/app/docs/guides/logging/page.mdx:95-118

Claim: "info is the default, in crust dev and in a built app" and "Under crust dev every level is mirrored, including debug, info and trace".

Actual evidence: src/logging/logger.ts configures `n = options.console === true || options.dev === true` only after the level gate; src/config/types-extra.ts documents `crust dev` streams every written record but no longer raises the level; src/logging/types.ts defines levels and SEVERITY. A record below the configured level is dropped before writing, so in dev at the default `info` level no `debug` or `trace` record exists to mirror.

Impact: readers expect debug/trace output in a default `crust dev` run and will conclude logging is broken when invokes do not appear.

Suggested fix: state that the mirror applies only to records that pass the level gate, and that seeing debug/trace requires raising the level via `--log-level` or `logging.level`.

### F3: typed-ipc map rule wording vs source

Severity: low

File: site/app/docs/guides/typed-ipc/page.mdx:18-19

Claim: only a type alias of an object literal gets the implicit index signature that satisfies `InvokeMap`, so an interface is rejected at the wrapper.

Actual evidence: src/bridge/typed.ts:25 declares `export interface InvokeMap { [command: string]: { input: unknown; output: unknown } }` and both wrappers constrain `M extends InvokeMap`. An interface without that index signature fails the constraint; the rule is about satisfying `InvokeMap`, not about an implicit index signature on a type alias specifically.

Impact: minor imprecision; a reader with an indexed interface may be confused about why it is rejected.

Suggested fix: reword to "a map must satisfy `InvokeMap`'s index signature; a plain interface without `[command: string]` does not".

### F4: layout.tsx nav reference

Severity: low

File: site/app/docs/layout.tsx:9

Claim: "One page per node in `lib/nav.ts`".

Actual evidence: file exists at site/lib/nav.ts. No mismatch found; recorded as verified.

Impact: none.

Suggested fix: none.

## Unverified

- limits/page.mdx numeric caps (SQLite connections, row caps, tray label bytes, dock badge bytes) could not be re-verified against source in this lane; flagged for a later pass if needed.
- wrap/wrap-site offline asset caps and refusal messages were compared against docs text only; no source walk performed for every refusal string.
- api-app command tables were compared against source where quick; deep verification of every field deferred.

## Notes

No em dash used. No source, docs or site files were modified. Report written early and updated incrementally.