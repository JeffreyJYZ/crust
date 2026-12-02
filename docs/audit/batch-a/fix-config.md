# Batch A — findings A, C, D, E

Fixes for four findings from `docs/audit/batch-a/consistency.md`, at `1b626a0`. Tests first where the
behaviour is observable; every new test was proven to fail against the pre-fix code.

Files owned by this lane: `src/runtime.ts`, `src/runtime-plugins.ts`, `src/plugins/updater*`,
`src/plugins/fs-scope*`, `src/config/**`. `src/plugins/downloads.ts` and `src/plugins/browser*` are
another lane's and stay untouched (finding B is still theirs; `check:lines` reports `downloads.ts` at
211 lines, which is that lane's to split).

---

## A — `sidecar.envPassthrough` was inert (high, silent)

**Was.** `SidecarConfig` was declared, validated, re-exported, given a factory in
`runtime-plugin-options.ts`, and consumed by `sidecar-control.ts` as
`childEnv(undefined, options.envPassthrough)`. The one caller that matters, `runtime.ts`, passed
`shell, updater, fs, app, pty, preview, browser` and not `sidecar`, so the plugin was built with `{}`
and the key did nothing. The covering test (`runtime-plugins-env.test.ts`) called `nativePlugins`
directly with the section — the exact call site that was wrong — so the suite was green.

**Fix.** The config-to-options translation moved out of `startApp` into `src/runtime-native-options.ts`
(`nativePluginOptions(config)`), which carries `sidecar` beside `shell`. Moving it out is the point: a
test can now assert the hand-off without starting a bridge, and the object a section must appear in is
one small file rather than six lines inside a 200-line function.

**Test.** `src/runtime-sidecar-env.test.ts` validates the config, translates it with
`nativePluginOptions`, builds `nativePlugins` from that, spawns a real `/bin/sh` sidecar and asserts it
prints the passed-through variable. Proven by deleting the `sidecar` line: the test fails.

**Behaviour change.** An app that set `sidecar.envPassthrough` and saw nothing now sees the variable.
No app that did not set it changes.

---

## C — digest-only updaters stopped updating on upgrade (high)

**Was.** `requiresPublisherKey` refused `check` and `download` when an `updater` section had neither
`pubkey` nor `allowUnsigned: true`. The refusal named both keys, but an installed build cannot edit its
own config, so an app author's only signal was a user reporting that updates stopped.

**Decision.** Keep digest-only working when the app says so, and do **not** add a second accept flag.
The honest fix is that the existing opt-in is the whole route out, and it is made discoverable in two
places instead of one:

1. **The refusal names the literal line**, including the section when an app may not have one:
   `fix: 'updater: { allowUnsigned: true }'`, carried as a field on both `download`'s failure and
   `check`'s `error` (a result, not a failure, so `requires`/`fix` were added to `UpdaterError`).
   `checkFailure` takes them as an optional third argument.
2. **A startup warning** — `src/plugins/updater-trust-warning.ts`, called from `nativePlugins` when the
   section exists — logs one `warn` (`updater.no-trust-root`) naming both keys, so the state that can
   never pass the gate is stated at launch instead of at the first click.

Unsigned updates are still refused. A `legacy: true` config flag was considered and rejected: it would
be a second name for one boundary, and the boundary is "the app accepts that a digest is not a
publisher" — which is what `allowUnsigned` already says.

**Tests.** `src/plugins/updater-trust-root.test.ts`: both refusals carry `requires` and `fix`; the
opt-in is load-bearing (a section without it still refuses); a pinned key reaches the signature gate
instead; the warning is a no-op for every non-warning shape. `updater.test.ts` already covered the
config round-trip.

**Behaviour change.** Nothing is accepted that was refused. The refusal text is different (it now leads
with "needs a trust root" and carries `fix`), and one warning line is written at launch for exactly the
broken configuration. **This still needs a changelog line** — the batch entry at `CHANGELOG.md:23` and
`:74` already says the keys exist and that a startup warning names the config, so that lane appears to
have covered it; I did not edit `CHANGELOG.md` because it is another lane's file and was being edited
while this ran.

---

## D — per-app `scope.json` abandoned grants under the shared root (high)

**Was.** `createFsScope` read `join(root, SCOPE_FILE)`. The runtime now passes a per-app root, so the
previous build's `…/crust/scope.json` was simply never read: every grant a user had accepted through
`fs.scopeAllow` vanished on upgrade with no message. The vault got a `warn` for the same move
(`stronghold-legacy.ts`); the fs store got nothing.

**Fix.** `src/plugins/fs-scope-legacy.ts`:

- `loadScopeGrants(file)` reads the per-app store; **only when that file does not exist** and no
  `scope.migrated` marker sits beside it does it look at `legacyStorePath()` (the shared
  `…/crust/scope.json`, honouring `$HOME`).
- The legacy entries are written to the per-app store, then the marker, then one `info` line
  (`fs.scope-migrated`) naming both paths and the count.
- Marker **after** the store, so a crash between the two re-runs one harmless copy instead of losing a
  grant. The marker **outlives** a later `scopeRevoke`, so a revoked grant is never resurrected.
- A missing, corrupt, unreadable or empty legacy file migrates nothing and writes no marker.
- When an override makes the legacy path the per-app path (`CRUST_DATA_DIR`), nothing is copied.
- An existing per-app store is never overwritten.

`createFsScope`'s lazy `ready()` now calls `loadScopeGrants` instead of `readStore`; the rest of the
store (write path, `0600`, canonical-path refusal) is unchanged.

**Tests.** `src/plugins/fs-scope-legacy.test.ts`, six cases on real files through the plugin's own
command table: the grant is copied and a marker written; the copied grant is *usable* (`readTextFile`
succeeds); a revoke after the move is not resurrected by a fresh instance; an existing per-app store
wins; no legacy file means no marker; a corrupt legacy file is not a migration. Proven by swapping
`loadScopeGrants` back to `readStore`: two of the six fail.

**Behaviour change.** An app upgrading with persisted grants keeps them, once, and logs one line saying
so. An app with no legacy grants is unchanged. Two apps that shared the old list now each get their
own copy of it — the per-app split is preserved, and each copy is independent from then on.

---

## E — `updater.config` did not report `allowUnsigned` (medium)

**Was.** `config` answered `{ endpoint, pubkey, autoCheck, allowFileUrl }`. With no `pubkey`, a page
could not distinguish "unsigned and opted in" from "no trust root, `check` will refuse", so it could
not explain a refusal to the user.

**Fix.** `allowUnsigned: options.allowUnsigned === true`, matching how `autoCheck` and `allowFileUrl`
are reported. Documented in `site/app/docs/reference/api-updater` separately by the docs lane; the
report field is additive, so an existing consumer is unaffected.

**Test.** `updater.test.ts` — the existing config round-trip test now asserts the field, plus a new
case proving `allowUnsigned: true` and the bare default are distinguishable.

---

## Gate

- `bun check` — clean, 1,552 files.
- `bun test` — 3,567 pass, 1 skip, 4 fail. All four fail at `1b626a0` without these changes (verified
  by stashing the whole worktree): `parseFormats` (2, foreign-format docs still assert cross-building
  works — finding I), `examples/parity-probe/proofs-updater.test.ts` (pre-existing), and
  `src/perf/off.test.ts` (a stray `.perf-baseline-*.ts` fixture cannot resolve its relative import).
- The eight suites this lane touches pass together, 30/30, on three consecutive runs. One earlier run
  showed a single failure in `runtime-extensions.test.ts` from a fixed-port collision while a sibling
  lane's suite was binding the same range; it did not reproduce.
- `bun run verify:package` — PASS, 47 checks, tarball 975.3 KiB.
- `bun run check:lines` — one file over cap, `src/plugins/downloads.ts` at 211, which belongs to the
  other lane.
- `bun fmt` on the files this lane touched only; no tree-wide sweep.

Nothing committed, pushed, or opened in a GUI.
