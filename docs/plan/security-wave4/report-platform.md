# Report — platform, packaging, storage, content world

All eight findings fixed in the owned files. Tests were red first; each red was observed before the
matching source edit. No app, GUI, e2e or long-lived process was started.

## Finding → change → proof

1. **`database.query` / `get` can write.** Added `src/plugins/database-readonly.ts`: the command
   prepares the SQL and checks SQLite's own `Statement.readonly` bit before stepping it. No SQL-text
   inspection, so `INSERT … RETURNING` and a writing CTE are refused by the engine while `SELECT`,
   `VALUES`, `EXPLAIN` and reading `PRAGMA` still work. The refusal is `sql-error` naming the command
   and saying it is read-only. `database.ts` routes both handlers through it; `exec` is unchanged.
   **Test:** `src/plugins/database-readonly.test.ts` — `INSERT … RETURNING` through `query` and a
   writing CTE through `get` both answer `sql-error` on a writable handle, and a later `SELECT`
   proves no row was written; a third test keeps SELECT/VALUES/reading-PRAGMA working.

2. **Database file mode.** `ensureDatabaseFile` now creates a writable database with `open(file,
   "a", 0o600)` and `chmod(file, 0o600)` after the containment check, so a new file starts private
   and an existing loose file is tightened. A `readonly: true` open skips both: reading a file must
   not create or change its permissions.
   **Test:** `src/plugins/database-mode.test.ts` — a new file is 0600, and a pre-existing 0644 file
   becomes 0600 on open.

3. **Sidecar symlink escapes the project at packaging.** `resolveSidecar` now folds both the project
   root and an existing target through `realpathSync` and refuses a target that is no longer under
   the real root; the returned path stays lexical so pages and existing tests see the declared
   path. `copySidecars` folds source and project root through async `realpath` again (a link can be
   swapped between validation and build), refuses an outside target, then copies.
   **Tests:** `src/packaging/sidecar-copy.test.ts` asserts a link to a file
   outside the project is refused and no copy lands in the bundle;
   `src/plugins/sidecar-locate.test.ts` asserts the validator refuses an outside link while an
   inside-project link still resolves. Existing manifest and missing-name tests still pass.

4. **`env: true` still admits Git launch variables.** Added `GIT_SSH_COMMAND`, `GIT_ASKPASS`,
   `GIT_EDITOR` and `GIT_SEQUENCE_EDITOR` to `INJECTION`, plus the `GIT_CONFIG_*` family (a
   `GIT_CONFIG_KEY_n` / `GIT_CONFIG_VALUE_n` pair can set `core.sshCommand` and `core.askPass`).
   Case folding still covers Windows spellings. Host-side `envPassthrough` is a different path and
   was deliberately left alone.
   **Tests:** `src/plugins/shell-env.test.ts` loops every new name under `env: true`, asserts
   `env-not-allowed`, and asserts the name appears in the refusal message.

5. **macOS window creation not exception-safe.** New `src/platform/darwin/window-cleanup.ts` owns
   `abandonCreatedWindow` (send `-close`, then `-release`, because `setReleasedWhenClosed: 0` keeps
   a closed window retained) and `withWindowCleanup`. `createNativeWindow` now enters that boundary
   immediately after a non-null window exists, so the raise, content-world install and load all
   run inside it; a throw closes and releases the untracked window and rethrows the original error.
   **Tests:** `window-cleanup.test.ts` proves close-then-release, release even when close throws,
   original error preserved, and no cleanup on success. `window-create.test.ts` checks the boundary
   encloses `raiseWindow`, the content-world install and the load — those native sends cannot be
   faked without AppKit.

6. **Browser surface creation leaks on exception.** All three adapters now hand a pending teardown
   to `open`'s catch. macOS `build` registers its `discard` before any step can throw; Linux hoists
   the allocated view and registration state and closes/deletes them in the catch; Windows hoists
   the child and the `undo` and calls it in the catch. Teardown failures never replace the original
   error. The Linux and Windows `open` construction moved into `browser-open.ts` so each stays
   under the line cap; the Windows throw-path tests moved into `browser-open.test.ts` with the
   shared `browser-fake.ts` fixture.
   **Tests:** `browser-adapter.test.ts`, `linux/browser.test.ts` and `windows/browser-open.test.ts`
   inject throws from `navInstall`, `newWebview`, `place`, `watch`, `surface` and assert the release
   call plus a typed `handler-error`; a native throw before any allocation is asserted not to
   tear anything down.

7. **Media capture fail-closed.** `assertCaptureInstall` now gates on the install status for every
   window: only `installed` and `already` pass, whatever `security.microphone` says. The grant flag
   still decides what an installed delegate answers. The old early return for `microphone: false`
   is gone.
   **Tests:** `media-capture.test.ts` asserts `missing`, `unavailable` and `occupied` throw with
   the microphone off and on, while `installed` and `already` pass.

8. **Content-world ordering.** The token check in `installContentWorldBridge` now runs before the
   shared-script count, so a tokenless dev window takes the fetch path even after a tokenised
   window installed the scripts.
   **Tests:** `content-world.test.ts` adds the missing reverse order: install on a tokenised URL
   first, then assert a new webview built from the same configuration with a tokenless dev URL
   returns `false`.

## Behaviour changes (for the changelog)

- `database.query` and `database.get` now refuse any statement SQLite marks as writing, including
  `INSERT … RETURNING` and CTE writes. This is the grant-boundary fix and has no opt-out.
- Writable database files are created 0600 and existing ones are chmodded to 0600 on open. A
  `readonly: true` open does not create or chmod.
- A sidecar whose declared path resolves through a symlink to a file outside the project is refused
  at config validation and at build; an inside-project symlink still works.
- Page-supplied `env` with `GIT_SSH_COMMAND`, `GIT_ASKPASS`, `GIT_EDITOR`, `GIT_SEQUENCE_EDITOR` or
  any `GIT_CONFIG_*` name is now refused even when the host set `env: true`. Host
  `envPassthrough` is unaffected.
- A macOS window whose capture delegate could not be installed now fails to open even without
  `security.microphone`; previously it opened with no deny delegate.
- A tokenless `crust dev` window after a tokenised window now uses the fetch path.

## Not fixed, needs a decision

- Nothing in the owned scope was left unfixed.
- Only a real GUI/native failure can prove the AppKit sends in finding 5 and a foreign-delegate
  install failure in finding 7 end to end. No app was launched, as instructed; the suites prove the
  ordering, the status gate and the fake-IO sends.
- A broad `bun test src/platform/darwin src/platform/linux src/platform/windows src/plugins
  src/packaging` run reported 2367 pass, 1 skip, 5 fail; all five are in the C-shim lane's Windows
  tests (`guard.test.ts`, `window-material.test.ts`, `shim-source.test.ts`, `imports.test.ts`). None
  is in a file I own. My 19 touched test files: 100 pass, 0 fail.

## Gates

- `bun check <29 touched files>`: `✓ No type errors in 463 files [205.39ms]`
- `bun test <19 touched test files>`: `Ran 100 tests across 19 files. [649.00ms]` — 0 fail
- `bun run check:lines`: `check:lines  PASS  no file exceeds 200 lines under src, scripts, examples, site, templates`
  (an earlier run was red on the C-shim lane's `10_prelude.c`; that lane split it before this final run).
