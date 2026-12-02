# Verify — storage, archive and updater

Tree audited: `dca3a24` (`1b626a0` plus `709e709`, `52b55ac`, `dca3a24`). Source reading plus
`bun:sqlite`/`node:fs` probes run in a scratch dir outside the repo. No app launched, no suite run.

| # | finding | verdict | severity (mine) | decisive file:line |
|---|---|---|---|---|
| S1 | read-only bit stops row writes but not file-level side effects | confirmed | medium | `src/plugins/database.ts:152`; `src/plugins/database-readonly.ts:21` |
| S2 | the 0600 tighten leaves `-wal` and `-shm` at 0644 | confirmed | medium | `src/plugins/database-name.ts:88-95`; `src/plugins/database.ts:99-102` |
| S3 | `PRAGMA` write/bare forms and `ATTACH` are not what the SQL guard covers | confirmed but overstated | low | `src/plugins/database-sql.ts:139-169` |
| S4 | per-app scope root abandoned grants; the `709e709` migration then re-imports revoked ones | confirmed | medium | `src/plugins/fs-scope-legacy.ts:38-57` |
| S5 | Stronghold AAD change opens an old vault; the *pre-per-app-root* vault is abandoned | confirmed but overstated | low | `src/plugins/stronghold-binding.ts:108-129`; `src/plugins/stronghold.ts:79-87` |
| S6 | the digest change does not invalidate a receipt in flight | wrong | — | `src/plugins/updater-receipt.ts:61-92` |
| S7 | `fs.remove`/`stat` of the scope root itself is now refused | confirmed | low | `src/plugins/fs.ts:91-96,168-176` |
| S8 | `setRules` cannot evade the cap by accumulation; the residual cost is per-request, not per-set | confirmed but overstated | low | `src/plugins/network.ts:163`; `src/plugins/network-rules.ts:90-134` |
| S9 | `allowUnsigned` is config-only; no page path reaches it | wrong (as a page vector) | — | `src/plugins/updater-signature.ts:106-116` |
| S10 | unconsumed downloads are capped and cleaned on eviction, not on a crash | confirmed but overstated | low | `src/plugins/updater-receipt.ts:42,48-59,72-78` |

## S1 — the read-only bit stops row writes, not every file effect

`query`/`get` branch on SQLite's own `statement.readonly` (`database.ts:152-153,169-170` →
`database-readonly.ts:20-27`). Probed in a scratch db: `INSERT … RETURNING`, a writing CTE and a
plain `DELETE` all report `readonly: false` and are refused. `PRAGMA journal_mode=WAL` is also
refused. `PRAGMA writable_schema=ON`, `auto_vacuum`, `foreign_keys=OFF` report readonly **and are
accepted**, but SQLite then applies them as a no-op (probed: `writable_schema` still 0). `REINDEX`
reports readonly, executes, and left a 53 KiB database byte-identical; `ANALYZE` reports readonly
and is refused.

So the read/exec boundary holds for data. The residual is that it is the *engine's* bit, not the
plugin's. Smallest fix if that is unwanted: refuse `REINDEX` beside `VACUUM INTO` at
`database-sql.ts:155-157`. Missing test: one asserting the file bytes are unchanged after a
pragma/REINDEX sweep through `query`, not just that rows are.

## S2 — the `-wal`/`-shm` siblings are 0644

`ensureDatabaseFile` creates and `chmod`s the database at 0600 (`database-name.ts:88-95`), then
`open` hands that path to SQLite (`database.ts:99-102`). The mode is applied to the main file only.
Probed: after `PRAGMA journal_mode=WAL` (reachable through `exec`) the directory holds
`t.sqlite`, `t.sqlite-shm` and `t.sqlite-wal`, the last two **0644** — a shipped
checkpoint/WAL from another local user, which is exactly the read the 0600 fix was meant to stop.

Fix: after opening, `chmod` `${target}-wal` and `${target}-shm` to 0600 when present, or set
`PRAGMA journal_mode` to a mode that creates no side files and refuse the journal pragma on
`exec`. Test: open in WAL via `exec`, assert every `notes.sqlite*` is 0600.

## S3 — the SQL guard's shape

`guardSql` (`database-sql.ts:139-169`) refuses `ATTACH`, `VACUUM INTO`, `load_extension` and a
`PRAGMA … DIRECTORY`. A bound `ATTACH` name is rewritten through `ensureDatabaseFile`, so the file
SQLite opens is the one inside the app root — correct. The `DIRECTORY` check is narrower than the
set of pragmas that name paths, and it is dead weight now that `query`/`get` only ever see readonly
statements; the real path-open gate is `safeAttach` (`:116-133`). Verdict: overstated rather than
wrong; the concrete fixes are the two above (REINDEX, journal side files), not this.

## S4 — the scope migration re-imports a revoked grant

Before this batch the runtime built both scope instances with no root (`eef278f` diff of
`runtime-i18n-scope.ts`), so grants lived in `~/Library/Application Support/crust/scope.json` for
every app. `1b626a0` moved the store per app (`runtime-plugins.ts:53`, `fs-scope.ts:84`), which by
itself silently abandoned every persisted grant. `709e709` added `loadScopeGrants`
(`fs-scope-legacy.ts:38-66`): on the first read of a per-app store it copies the legacy entries and
writes a `scope.migrated` marker.

The marker does guard the stated case: a later `scopeRevoke` cannot be undone, because the next
launch sees the marker (`:42-46`). The residue is real but narrower —

- the copy is **not** limited to the app that made the grant. App B, reading its own empty per-app
  store for the first time, imports every grant the *shared* file ever held, including paths app A
  granted. The cross-app leak the per-app root was fixing returns on exactly one launch per app.
- `writeStore(file, carried)` overwrites rather than merging, so `own` is always empty on that
  branch (`:41` returns when the store exists) — harmless today, but the comment at `:14` claims a
  merge that the code does not perform.

Fix: carry the app id into the legacy file's shape (or skip the migration when the legacy list
came from another app — it cannot be attributed, so the honest options are migrate-once into the
*first* app only, or refuse to migrate and log). Either way, make `:52` merge with `own`. Test:
seed the legacy store, build app A then app B, assert B does not inherit A's path.

## S5 — the Stronghold AAD change

`bindStore` (`stronghold-binding.ts:108-129`) unseals each legacy field **without AAD**, re-seals
with `entryAad(id, …)` and rewrites the file under the lock. `open` calls it before any command
reads (`stronghold.ts:79-87`). So the answer to "does an old vault become unreadable" is no: a v1
vault with no `binding` marker opens and is upgraded in place, and `isStrongholdFile` accepts a
missing `binding` (`stronghold-file-format.ts:88-89`). The `check` marker is sealed without AAD in
both builds, so `openStore` still proves the password.

What *is* lost is a vault from before the per-app root: `stronghold-legacy.ts` deliberately does
not read or copy `Application Support/crust/stronghold.json`, it only logs a warning when the new
per-app vault is created. That is a stated decision, not a defect, but it means every secret an
existing app stored is gone on upgrade with only a `warn` line. Severity low: it is loud, once,
and the data is unrecoverable by design. If durability is wanted, the migration is a copy of the
JSON file, which is safe because the KDF salt travels in the header.

## S6 — the digest change and receipts in flight

Wrong. Receipts are in memory and per plugin instance (`updater-receipt.ts:61-92`), so nothing
persists across the code change; a receipt recorded by the new build already carries the
type+mode+symlink digest (`updater-digest.ts:42-60`), and `install` recomputes with the same
function (`updater.ts:106,115`). A digest recorded by the old build cannot exist in a new process.
No invalidation is possible, and none is needed.

## S7 — `fs.remove` of the scope root itself

`scopedEntry` checks the resolved target *and* the entry's parent (`fs.ts:91-96`), so removing the
granted root itself is refused: probed, `remove(<granted root>)` answers `outside-scope` because
the parent is outside every prefix. Before this batch the resolved path alone was checked, so
removing the root worked. That is a behaviour change on a legitimate path, though deleting the
scope root recursively is destructive enough that refusing it is defensible — but it also refuses
`stat`/`list`? No: those use `scoped`, not `scopedEntry`, so reads of the root still work; only
`remove` and `rename` of the root are refused. Low, and arguably intended; document it in
`fs`'s command docs rather than "fix" it.

## S8 — the network rule cap

`readRules` bounds rule count (256), per-pattern length (2048), wildcards (32) and the aggregate
text (1 MiB) (`network-rules.ts:90-134`; constants `network-types.ts:27,36-37`). `setRules`
*replaces* `rules` (`network.ts:163`), so repeated submissions cannot accumulate past the cap —
the earlier concern does not hold. The residual cost is per request: every intercepted task runs
`rules.find(...)` synchronously on the main thread (`network.ts:103`), so 256 rules × 2048 bytes is
the worst case for *one* request, and that is bounded by the cap. Verdict overstated; no change
needed beyond maybe lowering 256 if a page-visible stall is measured.

## S9 — `allowUnsigned`

Config-only. It is read from `UpdaterOptions` (`updater-signature.ts:106-116`), which the runtime
builds from `config.updater` (`runtime-plugins.ts:67`), and validated as a boolean
(`src/config/validate-updater.ts:49-51`). `config()` reports it (`updater.ts:75`) but no command
writes it, and `download` only ever reads `options.allowUnsigned`. No page path exists. Verdict
wrong as a page vector.

## S10 — download cap and crash cleanup

`MAX_OUTSTANDING_DOWNLOADS` is 8 and evicts the oldest with its temp dirs (`updater-receipt.ts:72-78`);
`beforeExit` disposes the rest (`:48-59`). `download` removes its dir on every failure path
(`updater-download.ts:93-97`). What a *crash* does: `beforeExit` does not run on SIGKILL/SIGSEGV, so
temp dirs survive a killed process. They live under `tmpdir()` with a `crust-update-` prefix, so the
OS cleans them eventually; the cap bounds a live process, not a dead one. Overstated: the fix is a
sweep at startup of `crust-update-*` dirs older than some age, not a receipt change.
