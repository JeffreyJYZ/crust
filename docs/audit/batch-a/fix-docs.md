# Fix — docs, examples, changelog and the capability warning

Tree: `batch/a` at `604216a`. Owned this round: `site/**`, `CHANGELOG.md`, `examples/**`,
`templates/**`, and the new `src/plugins/capability-warning.ts` plus its wiring. No commit, push or
GUI.

## Findings F–M (first round, unchanged unless noted below)

- **F** sidecar guide — `stream` field, the 500-line ring, the line split, window scoping, cwd.
- **G** config reference — `envPassthrough` on `shell`/`pty`, a new `## sidecar` section,
  `updater.allowUnsigned` and the required-key rule; `SKILL.md` matches.
- **H** errors reference + `SKILL.md` — `too-many-requests`/429, its limits, and the `ready`
  consequence.
- **I** package formats + CLI reference + `SKILL.md` — host-only `--format`.
- **J** database guide — read-only `query`/`get`, `REINDEX` refused, `readonly` vs the gate, `0600`.
- **K** `CHANGELOG.md` — see the third section below.
- **L** `window:manage` — window guide, permissions table, `SKILL.md`.
- **M** `ctx.owner` — extensions guide and the api-window reference.

## Second round — §8.2, §1.1, §8.6

- **§8.2 config validation.** `reference/config-rules` states that `shell`/`pty`/`sidecar`/`updater`
  are unknown-key strict, and names the two remaining silent cases: an unset `envPassthrough` name
  (also in the shell guide) and `capabilities: []` meaning allow-all (also in permissions). No other
  key this batch added is silently permissive.
- **§1.1 complement pair.** New permissions section **"Two keys, or the pair is half-safe"**: the
  three failing shapes, the safe config, and the empty-array trap. The runtime warning proposed there
  was not added in that round because `src/` was not mine — **it is now, and it is added below.**
- **§8.6 fifth claim.** A 429 is a 4xx whose body is `ok: false`, so it takes `ready`'s refusal
  branch and latches permanently. Corrected in `SKILL.md` and `reference/errors`. Claims 1–4 stand.
- **§8.3.1 cleared.** I ran the CLI: `crust package --format appimage` on darwin prints
  `format "appimage" cannot be built on darwin — this host can build dmg` and exits **1** via
  `validate()`, before any action. My earlier "exits 0" read caught the pipe's status, not the
  command's. No code change was needed for the docs to be true.

## Corrections to my own earlier docs — the tree moved under them

Four claims I wrote from the first batch were made false by later commits, and are now fixed against
the source rather than the earlier reading:

- **`shell`, `pty`, `sidecar` environment.** `child-env.ts` now carries **thirteen** base variables,
  adding `LOGNAME`, `SSH_AUTH_SOCK` and `USERPROFILE`. Every page that listed "ten variables" and
  called `SSH_AUTH_SOCK` dropped is corrected; the shell example no longer asks for a variable that
  already crosses. Names are now secret-folded case-insensitively.
- **Drain bound.** `OUTPUT_MAX_MS` is now `undefined` — there is no default ceiling, because a fixed
  one truncated an honest slow writer. The docs say 750 ms of quiet after the direct child exits, and
  that a supplied ceiling makes the record carry `truncated: true`. The changelog's "hard 2 s
  ceiling" and "sidecar stops 100 ms / 1000 ms" were wrong and are replaced.
- **Sidecar readers** use the same 750 ms window, not 100 ms.
- **Scope migration.** The changelog claimed the shared `scope.json` is copied per app; it is
  deliberately **not** copied (the file has no app attribution, so copying would hand every app every
  other app's grants). The truth is one `fs.scope-legacy-abandoned` warning and a re-grant, and the
  entry now says that.

## Item 1 — examples and templates

Every `crust.config.ts` under `examples/**` and `templates/**` was loaded through the project's own
validator. Results:

| app | capabilities | updater | verdict |
| --- | --- | --- | --- |
| six templates | `app:greet`, `grants.main: ["app"]` | — | unchanged; every template page calls only `greet` |
| `examples/multi-window` | narrowed (below) | — | fixed this round |
| `examples/perf-probe` | `perf:*` + `window:capture` | — | unchanged |
| `examples/parity-probe` | allow-all | — | unchanged; drives plugins in-process, page invokes nothing |
| `examples/dogear` | allow-all | — | unchanged; all window calls target its own `main` |
| `examples/notes`, `hello`, `vite`, `extensions`, `native`, `perf-overlay` | allow-all | — | unchanged; no cross-window, no `query` write, no symlink mutation |
| `perf-static`, `perf-interaction` | no config | — | unchanged |

Two real defects were fixed, both documentation with copy-paste blast radius:

- **`examples/multi-window` passed the new `window:manage` rule by accident.** Its `main` grant was
  `window:*`, which covers `manage`, so the cross-window `setPosition`/`setSize`/`close` still worked
  — for a reason the example never stated. It is now the **narrow** form: `window:manage` plus the
  eight commands `main` actually calls, with `view` (held by `inspector` and `scout`) deliberately
  omitting `manage`, so those two windows resize themselves and cannot touch another. No example
  demonstrated that shape before; now one does.
- **The same README's "gaps" section was false.** It said navigation, find-in-page and downloads take
  no label from the page. They forward one now, under the same `window:manage` boundary. Replaced
  with the accurate statement plus the cross-window note.

No template ships a pattern the framework now refuses: all six narrow their capability table (so the
new open-capability warning does not fire for them), and nothing in `examples/` or `templates/` uses
`database.query` to write, mutates through a symlink, or inherits an environment it no longer gets.

## Item 2 — the changelog for what landed after `1b626a0`

`0.2.33` now has **26 Fixed** and **9 Changed** entries, behaviour changes first and marked
**Breaking**:

- Added from `709e709`: the cross-window credential chain through `navigation` (with `browser.*` and
  `preview.show` taking their owner from the credential only), download events bound to the window
  that started them, an ownerless private event dropped rather than broadcast, the 10 s per-chunk
  body idle deadline, the corrected per-app scope migration, the updater `fix` field, and the
  capability warning.
- Added from `fix-storage.md`: `REINDEX` refused by `query`/`get`, `-wal`/`-shm` siblings tightened
  to `0600`, `fs.remove`/`stat` of a granted scope root working again, and the crash-temp sweep.
- Added from `fix-config.md` / `fix-bridge.md`: the updater refusal's literal `fix` line and the
  startup warning's exact trigger.
- Corrected: the two wrong claims listed above (drain bound, scope migration), and "closing a window
  revokes its document token" narrowed to the **command** path, since a title-bar close still does
  not revoke (finding 8.5.1, another lane's fix).
- Added the ad-hoc sign failure leaving no bundle, from `sign-adhoc.ts`'s own new comment.

## Item 3 — the capability warning, added

`src/plugins/capability-warning.ts`:

- `allowsEverything(security)` — true for absent, `{}` and `capabilities: []`, matching the
  bridge's own open test in `capabilities.ts`.
- `warnOpenCapabilities(security)` — one `logEvent` at `warn` (`security.capabilities-open`) naming
  both edits, with the grant count as a field.
- `warnStartupRisks(updater, security)` — calls `warnUpdaterTrust` then the new warning, so the two
  halves of the pair are one line each at startup and the call site in `runtime-plugins.ts` stays a
  single line (that file was at the 200-line cap; it is at 200 again).

Wiring: `NativePluginOptions` gains `security?: SecurityConfig`, `nativePluginOptions` passes
`config.security`, and `nativePlugins` calls `warnStartupRisks(updater, security)`. It is a
**warning only** — nothing is refused, so every app that predates capabilities keeps working.

Test: `src/plugins/capability-warning.test.ts`, six cases against a real logger sink — fires once
for an absent table and names `security.capabilities` and `updater.pubkey`; fires for an empty array;
silent once a capability is declared; silent for capabilities with no grants (already deny-by-
default); a no-op that never throws with no logger; and `allowsEverything` agreeing with the bridge's
open test for all four shapes.

Docs: `guides/permissions` and `SKILL.md` now say the startup warning exists, so the open default is
visible rather than implied.

## Verification

```
bun test src/plugins/capability-warning.test.ts     6 pass, 0 fail
bun test <capability-warning, runtime-sidecar-env, updater-trust-root>   12 pass, 0 fail
bun check <the six files touched>                   ✓ No type errors in 524 files
bun run site:build                                  PASS  65 routes
bun run check:links                                 PASS  65 routes, every internal link resolves
bun run skill:check                                 PASS  SKILL.md command table is current
```

`bun run check:lines` reports nine files over 200, **none of them mine** — they are sibling lanes'
working-tree edits (`src/platform/darwin/shim/snapshot.c` 270, `30_blocks.c` 226, `preview.ts` 214,
`platform.ts` 207, `src/platform/linux/shim/90_snapshot.c` 204, `src/platform/windows/shim/*` 203–204).
My longest file this round is `runtime-plugins.ts` at exactly **200**; `capability-warning.ts` is 56,
its test 101, `multi-window`'s config 63 and README 100.

`bun check` resolves the whole import graph, so a full-tree run currently stops on a sibling's
uncommitted breakage (`src/platform/darwin/window-store.ts:66` — `Cannot find name 'releaseClosed'`).
My two new files type-check clean on their own (`capability-warning.ts` → 66 files, no errors;
`capability-warning.test.ts` → 71 files, no errors), and the three wiring edits were read back: the
import at `runtime-plugins.ts:24`, the destructure at `:48`, the call at `:71`, `security:
config.security` at `runtime-native-options.ts:26`, and `security?: SecurityConfig` at
`runtime-plugins-other.ts:35`.

## Not mine, found while verifying — for the owning lanes

- **`src/plugins/pty.ts` does not parse** at this tree: a sibling's uncommitted edit leaves a stray
  `}` at line 139, so any test importing it fails. I stashed and restored it untouched to prove my
  files compile; it needs the owning lane.
- **`src/platform/darwin/window-store.ts:66`** references `releaseClosed`, which is not defined —
  a second sibling's in-flight edit, and the reason a full `bun check` cannot pass right now.
  `src/platform/darwin/platform.ts:50` fails alongside it (TS2554), the same lane's work.
- **8.5.1 (high)** — a title-bar close still does not revoke the document token; only the
  `window.close` command path does. The changelog now says so rather than overclaiming.
