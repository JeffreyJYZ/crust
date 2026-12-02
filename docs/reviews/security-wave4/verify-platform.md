# Verify — platform, packaging, storage, content world

Scope: the eight items in continuation 3 of `00-findings.md` that concern TypeScript, packaging,
storage and the content world. Tree read at `eef278f` plus the uncommitted lane edits present in the
worktree. Source reasoning only: no app, no GUI, no test run, no new process. "Already fixed" means
the current file no longer contains the quoted defect; **none** of these eight is already fixed.
Today's lane edits touch browser ownership and close-on-window-close
(`src/platform/darwin/browser.ts:40-41`, `src/platform/windows/browser.ts:57`) and platform bindings
(`src/platform/darwin/platform.ts:7-12`), not the defects below. `window-create.ts`,
`media-capture.ts`, `content-world.ts`, `database*.ts`, `sidecar-copy.ts`, `sidecar-locate.ts` and
`shell-env.ts` are unchanged relative to `eef278f`.

| # | Finding | Verdict | Severity (mine) | Decisive line | Why |
| --- | --- | --- | --- | --- | --- |
| 1 | `database.query`/`get` can write | confirmed but overstated | medium | `src/plugins/database.ts:149-151` | `.all()` receives unfiltered SQL; a writable handle plus a `query` grant modifies data, but there is no capability escalation. |
| 2 | SQLite file mode not 0600 | confirmed | low (medium with a shared `CRUST_DATA_DIR`) | `src/plugins/database.ts:96-99` | No `chmod` anywhere in the database path; store and stronghold both set 0600. |
| 3 | Sidecar symlink escapes project root | confirmed | low | `src/packaging/sidecar-copy.ts:29-35` | Lexical validator plus following `stat()`/`copyFile()` copies the symlink target. |
| 4 | `env: true` admits Git launch variables | confirmed | medium, conditional | `src/plugins/shell-env.ts:9-19` | Denylist omits every `GIT_*` command-launching variable; host opt-in and an allowlisted program make it reachable. |
| 5 | macOS window creation not exception-safe | confirmed | low–medium | `src/platform/darwin/window-create.ts:146,170-172` | Window is raised before throws that skip every cleanup; registry learns of it only on success. |
| 6 | Browser surface creation leaks on throw | confirmed | low | `src/platform/darwin/browser.ts:115-117` (and linux:127-129, windows:121-123) | Outer catches return failures without releasing allocations made earlier in `open`. |
| 7 | Media capture policy not fail-closed | confirmed | medium | `src/platform/darwin/media-capture.ts:57` | A failed delegate install is ignored whenever microphone is disabled. |
| 8 | Content-world ordering in dev | confirmed | low | `src/platform/darwin/content-world.ts:66-67` | Shared script count is read before the token check, so a tokenless window after a tokenised one takes the bridge path. |

## 1. `database.query` / `database.get` can execute writes

**What the code does.** `query` calls `db.prepare(checked.sql).all(...)`
(`src/plugins/database.ts:149-151`); `get` calls `.get(...)` (`src/plugins/database.ts:166-168`).
`guardSql` checks only `ATTACH`, `VACUUM INTO`, `load_extension` and a directory `PRAGMA`
(`src/plugins/database-sql.ts:149-168`) — no check of statement intent. `exec` alone uses `.run()`
(`src/plugins/database.ts:130`). Handler keys are `plugin.command` (`src/plugins/define.ts:2`), so
an app can grant `database.query` while withholding `database.exec`. `readonly: true` is a real
read-only SQLite open (`src/plugins/database.ts:95-99`), and `database.test.ts:169-195` proves a write
on such a handle fails.

**What that means.** With a writable handle, `INSERT ... RETURNING` submitted through `query`
both writes and yields rows through `.all()`; SQLite applies the change when the statement is
stepped, so no `exec` grant is needed. That single primitive is enough; the finding's broader claim
about plain non-returning writes depends on Bun's result conversion and was not probed here. Impact
stays inside the app's data root and requires an app that deliberately grants `query` but not
`exec`: a grant-boundary violation, not a privilege escalation. Author's "High" is not supported.

**Smallest fix.** Pass the command's read-only intent into `guardSql`; for `query`/`get` accept only
statements whose leading keyword is `SELECT`, `VALUES` or `EXPLAIN` (reject `WITH`, `PRAGMA` and all
write keywords). Keep the existing `ATTACH`/`VACUUM`/`load_extension` rules.

**Test needed.** Yes: a writable handle, `INSERT ... RETURNING` through `query` and `get`, assert
`sql-error` and assert the row is absent afterwards.

## 2. Database file permissions

**What the code does.** `ensureDatabaseFile` creates the parent with plain `mkdir(..., {
recursive: true })` and returns after a canonical containment check
(`src/plugins/database-name.ts:77-86`). `open` then calls `new Database(file, ...)`
(`src/plugins/database.ts:96-99`) with no mode argument and no later `chmod`. By contrast
`writeStore` writes the temporary store file with `{ mode: 0o600 }` (`src/plugins/store-file.ts:87`)
and stronghold writes with mode plus an explicit `chmod` (`src/plugins/stronghold-file.ts:187-188`).

**What that means.** SQLite creates the file with its usual POSIX creation mode 0644 before the
umask; with the common 022 umask the database ends up 0644, and the directory 0755. The default root
is under the user's home (`src/plugins/window-persist-store.ts:25-29`), which usually limits other
users on macOS; the exposure becomes real when `CRUST_DATA_DIR` names a shared directory.

**Smallest fix.** `await chmod(file, 0o600)` in `ensureDatabaseFile` after the containment check,
before `new Database()`. This also tightens an already-existing loose file.

**Test needed.** Yes: open a database in a temp root and assert `stat(file).mode & 0o777 === 0o600`.

## 3. Sidecar symlink escapes the project root at packaging time

**What the code does.** `resolveSidecar` validates only lexical segments with `resolve` and a
prefix check (`src/plugins/sidecar-locate.ts:44-51`); config validation reuses the same lexical rule
(`src/config/validate-build.ts:28-37`). The packager calls `stat(source)` and
`copyFile(source, target)` (`src/packaging/sidecar-copy.ts:29-35`); both follow symlinks. The target
path is built from the declared name (`:33`), so the copy lands at a safe in-bundle path, but its
bytes come from the symlink target outside the project. `sidecar-copy.test.ts:23-69` has no symlink
case.

**What that means.** A symlink inside the project pointing outside it passes validation and is
copied into the app. Input is `build.sidecars` from the developer's config, not page input, so this
is a build-integrity issue (relevant when building an untrusted checkout), not a page-reachable
capability bypass.

**Smallest fix.** In `copySidecars`, `lstat(source)` and reject `isSymbolicLink()`; or `realpath`
the source and re-run containment against `resolve(options.projectDir)`.

**Test needed.** Yes: a symlink inside the temp project pointing at a file outside, assert
`copySidecars` throws and the bundle has no copy.

## 4. `env: true` still admits Git command-launching variables

**What the code does.** `INJECTION` lists nine names plus the `dyld_` family
(`src/plugins/shell-env.ts:9-31`): `NODE_OPTIONS`, `BASH_ENV`, `ENV`, `GIT_EXEC_PATH`,
`PYTHONSTARTUP`, `PERL5OPT`, `RUBYOPT`, `LD_PRELOAD`, `LD_LIBRARY_PATH`. No `GIT_SSH_COMMAND`,
`GIT_ASKPASS`, `GIT_EDITOR` or `GIT_SEQUENCE_EDITOR`. Page-supplied `env` is refused unless the host
sets `shell.env: true` (`src/plugins/shell.ts:4`, `src/plugins/shell-resolve.ts:78`); once opted in,
only the denylist applies (`src/plugins/shell-env.ts:61-69`). `shell-env.test.ts:32-43` does not test
any Git variable. Note also that config `envPassthrough` intentionally accepts `GIT_SSH_COMMAND`
(`src/config/validate-env-passthrough.test.ts:24-33`), so this class of variable is treated as
legitimate host configuration, not a secret.

**What that means.** Reachable when an app opts into page-controlled `env` and allowlists a program
that launches helpers from these variables — `git` with a remote operation is the obvious case.
The shell plugin never invokes a shell, but the allowlisted program itself becomes the launcher,
which is exactly what the denylist claims to stop. Conditional on two host choices; medium, not a
default-app vulnerability.

**Smallest fix.** Add `GIT_SSH_COMMAND`, `GIT_ASKPASS`, `GIT_EDITOR`, `GIT_SEQUENCE_EDITOR` and
`GIT_CONFIG_*` forms to `INJECTION` (case folding at `:26-30` already covers Windows spelling).

**Test needed.** Yes: add the names to the opt-in refusal loop in `shell-env.test.ts:32-43`.

## 5. macOS window creation is not exception-safe

**What the code does.** `createNativeWindow` creates the NSWindow at
`src/platform/darwin/window-create.ts:62`, raises it at `:146` (`raiseWindow` sends
`orderFrontRegardless`, `src/platform/darwin/window-order.ts:38-41`), then can throw at
`:170-172` (`installContentWorldBridge` / `shim_webview_load`) and at earlier steps
(`:83`, `:96`, `:121`, `:131`, `:141`). No `try`/`catch` or cleanup exists. `DarwinPlatform.createWindow`
registers the handle only after the whole function returns
(`src/platform/darwin/platform.ts:108-109`). Windows cleans up explicitly on both failure paths:
`shim_window_destroy(hwnd)` at `src/platform/windows/window-open.ts:104`, and
`shim_webview_close(hwnd)` followed by `shim_window_destroy(hwnd)` at `:118-119`.

**What that means.** A late failure leaves a raised, visible NSWindow that no tracked handle can
close. `setReleasedWhenClosed: 0` (`window-create.ts:73`) is deliberate for tracked windows but
makes the orphan persist. Low–medium: requires a native failure, and the consequence is an unmanaged
window, not a capability bypass. **Not fixed by today's work** — `window-create.ts` is unmodified;
the `platform.ts` diff is only the binding import/call.

**Smallest fix.** Wrap everything after `win` is created in `try`/`catch`; in the catch send
`-close` to `win`, release it (the close path at `src/platform/darwin/windows.ts:55` and
`src/platform/darwin/window-adapter.ts:91` documents the retained-object rule), then rethrow.

**Test needed.** Yes, mac-only: a fake shim that throws on `shim_webview_load`, assert close/release.

## 6. Browser surface creation leaks on exception

**What the code does.** All three adapters clean up on explicit false/status returns but not in
the outer catch:

- macOS: `newWebview()` at `src/platform/darwin/browser.ts:47`, then `shim_browser_view_new()` at
  `:50-51`; if the latter throws, the `discard()` helper at `:55-61` is never called. Catch at
  `:110-117` only returns `asFailure(error)`.
- Linux: `p.newView()` at `src/platform/linux/browser.ts:85`, then `p.place()` at `:88`; a thrown
  `place` skips `p.close(web)` at `:89`. Catch at `:127-129` has no close.
- Windows: `p.child(...)` at `src/platform/windows/browser.ts:87`, then `p.surface(...)` at `:90`;
  a thrown `surface` skips `p.release(child)` at `:92`. Catch at `:121-123` has no release.
  The existing tests (`src/platform/windows/browser.test.ts:44-93`) flip native status flags, never
  throw, so they prove only the explicit-failure paths.

**What that means.** FFI exceptions and native allocation failures leak a webview, GTK widget or
child HWND. Low: the failure is rare and capacity is bounded on Windows, but an app that repeatedly
hits it accumulates native resources. **Not fixed by today's work:** the lanes added owner-instance
tracking and close-time release (`:40-41` darwin, `:57` windows, linux `browser-store.ts`), leaving
the catches at the lines above unchanged.

**Smallest fix.** Hoist the allocated handle into a variable visible to the catch and call the same
`discard()` / `p.close(web)` / `p.release(child)` there, guarding against double release.

**Test needed.** Yes: fake ports with a `throw` flag per native call, assert the release call appears
after `open` returns `ok: false`.

## 7. Media capture policy is not fail-closed

**What the code does.** `installWindowMediaCapture` calls `installMediaCapture`, then
`if (!microphone) return;` before checking the status
(`src/platform/darwin/media-capture.ts:55-59`); the throw at `:60-63` happens only when microphone
is enabled. `window-create.ts:93` calls it for every window. The native source states that an
unimplemented capture delegate behaves as `WKPermissionDecisionPrompt` and that a TCC request from
a bundle without a usage-description terminates the process
(`src/platform/darwin/shim/media_capture.c:3-9`). Install failures are real statuses: no selector
(1), class could not be built (3), existing foreign delegate (5), at `:113-127`.

**What that means.** With microphone disabled and a failed install, no deny delegate is attached,
so a page's `getUserMedia` can reach a system prompt or kill a bundle that never declared camera or
microphone usage. Medium: it needs a native install failure plus a page that requests capture, but
the whole point of installing on every window is to make that case safe.

**Smallest fix.** Remove the early return: throw unless the status is `installed` or `already`,
regardless of `microphone`. The grant flag still decides whether the delegate grants or denies.

**Test needed.** Yes: inject status `unavailable`/`occupied` with `microphone: false` and assert
window creation refuses. `media-capture.test.ts:26-50` covers only successful install and a null
webview.

## 8. Dev-mode content-world ordering

**What the code does.** `installContentWorldBridge` reads `scriptsOn(web) > 0` at
`src/platform/darwin/content-world.ts:66` and returns `true` there; only `:67` checks
`[?&]token=`. The configuration is one shared object for the process
(`src/platform/darwin/webview-configuration.ts:21-25`), and WebKit gives its scripts to every webview
built from it (`content-world.ts:28-34`). The isolated script uses `params.get("token") || ""` and
sends `authorization: "Bearer " + token` (`src/platform/darwin/content-world-source.ts:25,74`).
The page client prefers `window.crustInvoke` whenever it exists
(`src/bridge/client/invoke.ts:48-49`), so a tokenless dev page takes the bridge transport with an
empty credential.

**What that means.** Create a tokenised window first, then a `crust dev` window: the second sees the
installed scripts, reports success, and its invokes go out as `Bearer ` and fail. Dev-only usability
defect, no credential disclosure; low. The tests run in the opposite order: the tokenless refusal is
asserted at `src/platform/darwin/content-world.test.ts:38-44`, before the tokenised installs at
`:46-65`. The reverse order is not tested, as the finding says.

**Smallest fix.** Move the token check above the `scriptsOn` check and return `false` for a tokenless
URL unconditionally.

**Test needed.** Yes: install with a tokenised URL first, then assert `installContentWorldBridge(web,
"http://localhost:5173/") === false` on a new webview from the same configuration.
