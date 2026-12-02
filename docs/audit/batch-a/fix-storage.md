# Fix — storage, archive and updater

Tree: `batch/a` at `604216a`. Owned paths only: `database*`, `stronghold*`, `fs*`, `network*`,
`updater*`. No commit, no push, no GUI launch.

Every fix below has a test that was run against the pre-fix code and failed. The check for each was
the real one, not a restatement of the diff: the file bytes, the file modes, the path the app is
actually refused, the records in the log.

## Behaviour changes a user can see

- **`database.query` and `database.get` now refuse `REINDEX`.** It reports `readonly = 1` to SQLite
  and rewrites the database file, so a page granted only a read command could change the bytes. The
  refusal is `sql-error` with `REINDEX` in the message, like the other statement refusals.
- **A SQLite database that was left in WAL mode by another build is tightened to `0600` on open,
  including its `-wal` and `-shm` siblings.** Before this, only the main file was tightened and the
  two siblings stayed at the umask default (`0644`), which is a readable copy of the data.
- **Persisted `fs` grants from the pre-per-app shared store are no longer carried over into an app's
  per-app store.** They are not silently lost either: the first read of a per-app store with a
  non-empty shared `scope.json` writes one `warn` record, `fs.scope-legacy-abandoned`, naming both
  paths and the count. The shared file is left in place for an operator to inspect. A user who had
  accepted a grant once must re-grant it through `fs.scope` in the app config.
- **`fs.remove` of a granted scope root, and `fs.stat` of it, work again.** They were refused after
  the link-entry rule added a parent check; the check is now skipped for a path that *is* a granted
  prefix. `fs.rename` of the root to a destination outside the grant is still refused, which is
  correct: the destination's parent is outside the boundary.
- **The updater sweeps temp directories a killed process left behind, at startup.** Only the
  plugin's own `crust-update-` / `crust-extract-` prefixes under `tmpdir()`, and only directories
  older than a day, so a concurrently running download is never touched.

## S1 — the read-only bit stops row writes, not every file effect (medium, confirmed)

`prepareRead` (`database-readonly.ts:21`) branches on `statement.readonly`, which is
`sqlite3_stmt_readonly`. That bit is the **row** boundary. Probed: `REINDEX` reports `readonly = 1`,
executes from `.all()`, and rewrites the database file; `PRAGMA writable_schema` / `auto_vacuum` /
`foreign_keys` / `journal_mode` also report readonly and are refused by SQLite itself as no-ops or
errors, so the only reachable file effect was `REINDEX`.

Fix: `fileEffect(sql)` in `database-sql.ts` refuses a statement whose leading word is `REINDEX`, and
`query`/`get` run it before `prepareRead`. The lexer already split on real statement boundaries, so
a `REINDEX` hidden behind a comment or a quoted string is still found and a multi-statement string
cannot smuggle one past.

Test: `database-file-effect.test.ts`. It hashes every `notes.sqlite*` file, runs the sweep through
`query`, and asserts the fingerprint is byte-identical. Against the pre-fix code the `REINDEX` arm
fails on `answer.ok` being `true`; the pragma arm is unaffected either way, which is why the
`REINDEX` arm is the one that pins the fix.

## S2 — the `-wal`/`-shm` siblings are 0644 (medium, confirmed)

Probed first, because the finding needed a reachable state: a fresh database created by
`ensureDatabaseFile` and then switched to WAL gets `0600` on all three files, since SQLite applies
the main file's mode to siblings it creates. The loose case is a set **already on disk** from an
earlier build, seeded at `0644`:

```
notes.sqlite 644   notes.sqlite-shm 644   notes.sqlite-wal 644
   ... after ensureDatabaseFile + open ...
notes.sqlite 600   notes.sqlite-shm 644   notes.sqlite-wal 644
```

Fix: `tightenDatabaseFiles(target)` in `database-name.ts` chmods the main file and every journal
sibling that exists (`-wal`, `-shm`, `-journal`). A missing sibling is the normal case and is
skipped rather than created, and a readonly open still touches nothing.

Test: `database-mode.test.ts`, new third case. It seeds a WAL database, chmods the set to `0644`,
reopens, and asserts each existing `notes.sqlite*` is `0600`. Before the fix it fails with
`Expected: "600" Received: "644"` on the `-wal` arm.

The alternative the finding suggested, refusing the journal pragma on `exec`, was not taken: WAL is
a legitimate and commonly wanted mode, and refusing it would remove a feature to avoid a mode bit.
Tightening the siblings fixes the read without changing what a page may do.

## S4 — the scope migration re-imports grants (medium, rewritten per the second pass)

The audit's first verdict was "re-imports revoked grants"; the second pass is the sharper and
correct one, and it is what this fix implements.

`fs-scope-legacy.ts` copied the **whole shared grant list** into every app's first read. That file is
`~/Library/Application Support/crust/scope.json`, a list of absolute paths with **no app
attribution**, so `709e709` handed app B every grant app A ever accepted. That is the cross-app leak
the per-app root exists to fix, reintroduced once per app.

The import is gone, not narrowed. There is no honest way to split an unattributable list, so:

- the per-app store starts empty and is never seeded from the shared file;
- a non-empty shared file with no per-app store writes **one** `warn` record,
  `fs.scope-legacy-abandoned`, naming both paths and the number of grants not carried over, so the
  user is told rather than silently losing access;
- the marker `scope.migrated` is written **after** `writeStore(file, own)` has made the per-app store
  durable, so a crash in the window re-runs one harmless notice rather than letting a later revoke be
  overwritten by a resurrected import;
- the shared file is left untouched, never deleted, so an operator can inspect it.

The module's header comment was rewritten to say what it now does; the old one claimed a merge the
code never performed.

Tests: `fs-scope-legacy.test.ts`, rewritten. Against the pre-fix code two fail (`an app with no store
does not receive another app's grants` and `a notice is produced once, and a second open produces no
second notice`, the latter because the record event name and level are new). The cases:

| case | asserts |
|---|---|
| app with no store | `scopeList` is empty and the old path is refused `outside-scope` |
| shared file untouched | read back byte-identical after two plugin instances |
| notice once | exactly one `fs.scope-legacy-abandoned` record at `warn`, from two opens |
| revoke after | a grant revoked post-notice is still gone on a fresh plugin |
| existing store | own entries kept, old path absent, no marker written |
| no shared file | empty list, no marker |
| corrupt shared file | empty list, no marker |

The notice test reads the real log through `tailRecords` rather than stubbing `logEvent`, so the
assertion is on the record a user would find, not on a call shape.

## S7 — `fs.remove`/`stat` of the scope root (low, confirmed)

`scopedEntry` checked the entry and its parent. A granted prefix's parent is by definition outside
the boundary, so the root became unremovable and un-renamable while `stat` and `list` still worked —
a behaviour change on a legitimate path.

`stat` was never actually broken: it uses `scoped`, not `scopedEntry`. The finding's parenthetical is
right about that, and the test pins it so it stays true.

Fix: `scopedEntry` skips the parent test for a path equal to a granted prefix (`samePath`, so a
case-folding filesystem is handled), and keeps it for everything else. A child of the root still has
an in-scope parent, and a link pointing outside is still refused.

Test: `fs-scope-root.test.ts`. The `remove` case fails on the pre-fix code with `outside-scope`.

## S10 — unconsumed downloads and a crash (low, overstated)

The receipt cap (8, evicting with temp dirs) and `beforeExit` are real; what they cannot cover is
SIGKILL or a segfault, which runs no cleanup. The audit's severity call is right: the dirs live under
`tmpdir()` with disposable content.

Fix: `updater-temp.ts` — `staleTempDirs` / `sweepTempDirs`, matching only `crust-update-` and
`crust-extract-`, only directories, only older than `MAX_TEMP_AGE_MS` (24 h). `createUpdaterPlugin`
calls it once, fire-and-forget, so a sweep can never delay or fail a plugin construction.

Test: `updater-temp.test.ts`, four cases (selection, removal leaving the fresh and foreign dirs,
missing tmpdir, both prefixes). The selection and removal cases fail against the pre-fix tree
because the module did not exist; the age bound is the part that matters, so the fresh dir is
asserted to survive.

## S3, S5, S8 — confirmed but overstated; deliberately no change

Each was read against the code. None gets a change, for the reason the finding itself gives:

- **S3.** The `PRAGMA … DIRECTORY` refusal is dead weight now that `query`/`get` only see readonly
  statements, and `safeAttach` is the real path gate — which the finding says. The one concrete
  residual it names, `REINDEX`, is S1 and is fixed there. Widening the pragma list would be adding
  refusals no reachable statement needs.
- **S5.** A v1 vault without a `binding` marker opens and is upgraded in place; `isStrongholdFile`
  accepts a missing marker, so no old vault becomes unreadable. The lost pre-per-app vault is a
  stated decision (cross-app keys with no app identity, the same shape as S4) and the current
  behaviour already writes one loud `warn`, which is the honest remedy. Copying that JSON wholesale
  would reintroduce exactly the leak S4 just removed, so it is not done.
- **S8.** `setRules` replaces rather than appends, so accumulation past the cap is impossible. The
  residual cost is per-request match over at most 256 × 2048 bytes, bounded by the cap. Lowering 256
  would be a change to satisfy the wording, not a measured problem.

## S6 and S9 — verdicts verified, left alone

- **S6 (wrong).** `createReceipts` builds a `Map` inside the plugin factory closure
  (`updater-receipt.ts:61-92`), and `install` reads it with `receipts.get` in the same instance
  (`updater.ts:95`). Nothing is serialised, so a receipt from an older build cannot exist in a new
  process, and the digest is recomputed by the same function on both sides. No invalidation is
  possible or needed.
- **S9 (wrong as a page vector).** `allowUnsigned` is read from `UpdaterOptions`
  (`updater-signature.ts:115`), built from `config.updater` and validated as a boolean
  (`validate-updater.ts:49-51`). `config()` only reports it back (`updater.ts:80`); no command
  writes it, and `download` reads nothing else. No page path reaches it. Verified by reading the
  three sites, not by assuming the audit was right.

## Gate state

- `bun check` — clean over the whole tree (1 557 files).
- `bun test` over `database`, `fs`, `updater`, `stronghold`, `network` — 256 pass, 0 fail.
- `bun run check:lines` — the three remaining failures are `src/platform/darwin/notifications/30_blocks.c`,
  `src/platform/windows/shim/34_slots.c` and `src/platform/windows/shim/32_env.c`. Those are the
  Windows TCC lane's files and were already over the cap at `HEAD` (194→226, 200→204, 198→203); none
  is mine and none was touched. `fs.ts` was 201 after the S7 change and is now under the cap, because
  its two call wrappers moved to `fs-attempt.ts`.
