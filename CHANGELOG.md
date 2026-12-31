# Changelog

Newest first, one line per entry. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), versions follow semver.

`0.1.21` was the last published package version and the last git tag before this one. `0.1.22` is the wave that made Windows work, proved the three installers by artefact, and shipped the standalone release pipeline.

## [0.2.66] - 2026-12-31

### Fixed

- **The Windows arm64 runtime proof accepts the scaffold's plain logs.** `windows-arm-runtime` still matched the old padded `greet` line with `(page call answered)`, so the v0.2.65 tag run failed after the app opened, answered `greet: hello crust` and proved both resizes. The inline test scaffold now prints `window open` and `greet: hello crust`, and the proof asserts those lines.

### Internal

- fix(ci): match plain scaffold logs in windows-arm runtime proof (#346)

## [0.2.65] - 2026-12-31

### Added

- **GitHub release workflows are opt-in and can be added later.** `crust init <dir> --github` writes `.github/workflows/release.yml` beside the scaffold, and the new `crust workflow [dir]` command adds the same workflow to an existing app, defaulting to the current directory and refusing to overwrite. Scaffolds no longer create the workflow unasked.

### Changed

- **Scaffolds and examples share one minimal style.** Plain, React, Next, Svelte, Vue, Solid and the hello and Vite examples now use a white background with black system sans text and clean black buttons instead of the previous dark card stylesheet. Solid, Svelte and Vue pages no longer pass inline style objects or strings.
- **Scaffold `main.ts` entries are simpler and log plain lines.** Entries end with `void main();` instead of catching and calling `process.exit`, so generated apps no longer depend on Node's `process` type, and lifecycle logs print `window open`, `window closed; quitting` and `greet: hello ...` rather than padded columns.
- **Template security configs explain their least-privilege grants.** Comments spell out that capabilities deny by default, what the main window's `app:greet` grant allows, and when the broad `app:invoke` alias makes sense while sketching.
- **Scaffold ignores cover `.crust/`.** The local single-file and dev cache directory stays out of git in generated apps.

### Fixed

- **Test runs keep focus on the original app.** Focus restore no longer falls back to Ghostty when the frontmost app cannot be captured; verified restores retry `open -a` on missed polls, and e2e, butter-sweep and probes report whether focus restoration landed.
- **Docs and SKILL corrected from the audit.** Stale commands, file lists, logging and lifecycle details, single-instance, typed IPC, error references and release-page claims were updated; the CLI reference now lists `crust workflow`, `crust init --github` and all ten commands.

### Internal

- fix(scaffold): opt-in workflow, minimal CSS, focus retry (#345)
- fix(templates): unify boilerplate design and harden focus restore (#344)
- docs: fix audit findings, contributor AGENTS and e2e focus restore (#343)
- docs: polish README wording and formatting

## [0.2.64] - 2026-12-20

### Fixed

- **Windows ARM runtime proof workflow type-checks under Bun 1.5.** The resize-proof scaffold now types its HWND (`hwnd`/`findWindow()`) as `any`, so Bun 1.5 AOT type-checking accepts the dlopen'd `user32` `Pointer` parameters. The v0.2.63 workflow failed with TS2345; the fixed workflow's dispatch proof passed on windows-11-arm. No user-facing runtime changes beyond the CI proof fix.

### Internal

- fix(windows-arm-runtime): type HWND as any for Bun 1.5 AOT (PR #341)

## [0.2.63] - 2026-12-20

### Added

- **Bun 1.5 is now the supported toolchain.** Release and proof workflows pin Bun 1.5.0 (previously 1.4.4); `@types/bun` and `bun-types` move to 1.5.x. `bun check`, `bun test`, and the full gate already run green on 1.5.0.
- **`crust build` now compiles with AOT.** Builds use `bun compile --trim` with `--aot-allow-code-from-disk` and `--compile-autoload-dotenv`, replacing the removed `--bytecode` path and the top-level-await fallback. Measured app binaries drop from 77.3 MB to 66.8 MB (-14%) and crust's own standalone binary from 148.7 MB to 138.0 MB, with standalone startup falling from 47.2 ms to 21.0 ms.
- **`crust build --no-aot` escape hatch.** Apps that fail the new type gate can build with `bun compile --no-aot --trim` instead, with no second code path.
- **`bun lint` and incremental checking are available.** `bun run lint` runs `bun lint src scripts`; `bun run check:incremental` runs `bun check -i`. `scripts/test-all.ts` now feeds test files through `bun test --files-from`.

### Fixed

- **Type errors now fail the build.** `bun compile` type-checks the whole graph, so a type error stops the build instead of shipping. The old bytecode path broke every scaffold template on Bun 1.5; AOT compiles their top-level `await app.run()` cleanly.
- **Standalone release builds are host-only.** AOT cannot cross-compile, so `scripts/build-standalone.ts` refuses cross-target requests with a named error and the release matrix now runs each target on a matching host runner, including `macos-15-intel` and `ubuntu-24.04-arm`.
- **Bridge and diagnostic serve modes are pinned to development.** `Bun.serve` now defaults to production on 1.5.0; the bridge, `testing-live-harness` and the Darwin network probe pin `development: true` so error pages and stack traces stay available, with focused tests for each.
- **The single-file dev bundle keeps development React.** `single-build.ts` passes `development: options.dev` so `crust dev app.tsx` no longer inlines `NODE_ENV=production` into dev bundles.
- **Testing activation aliases were widened.** AOT type-checking exposed that `TestingActivation` omitted the documented `none` and `auto` aliases on generated wrapped configs; they are now accepted and normalized in `activation-policy.ts`.
- **Async test assertions and fake timers were fixed for Bun 1.5.** Floating `.resolves`/`.rejects` assertions are awaited, and the PTY shutdown test flushes the exit microtask before advancing the grace timer.
- **The wrap appearance e2e now runs as a test launch.** Its probe command carries `CRUST_TEST=1`, so the launched app stays passive instead of activating.
- **`docs/agents/tests-fixes.md` trap annotation updated.** Bun 1.5.0 no longer leaks `mock.module()` into the next test file without `--isolate`.

### Changed

- **CI and release pins move to Bun 1.5.0** in `release.yml`, `windows-arm-runtime.yml`, and `windows-fetch-proof.yml`; `ci.yml` keeps floating `setup-bun@v2` (already resolves 1.5.0).
- **`bun.lock` regenerated** for `@types/bun`/`bun-types` 1.5.0; `bun install --frozen-lockfile` verifies cleanly.
- **`bunfig.toml` gains `[lint] ignorePatterns`** for `src/cli/migrate/fixtures/**` (deliberately unresolved sample user code), so `bun lint src scripts` exits 0 with 325 warnings and 0 errors.
- **`README.md` gains a Development section** documenting `check:incremental`, `lint`, `lint:fix`, and the tsbuildinfo artifact.
- **Standalone AOT binaries can run TypeScript without a system `bun`.** `crust dev` now spawns the hidden `crust runtime <file>` path instead of relying on `BUN_BE_BUN=1`, because AOT strips the Bun CLI.

### Limits

- Only darwin-arm64 was executed locally for the AOT and size measurements; Windows and Linux AOT binaries are verified by their native release CI legs.
- `bun lint src scripts` reports 325 advisory warnings and 0 errors today; warnings stay non-failing.
- `--trim` keeps native/ffi machinery, `Bun.serve`, and the two disk-import sites; `--explain=trim` audits any future regression.

### Internal

- fix(build): migrate compileTo to bun compile --trim
- fix(build): remove --aot injection from build-standalone.ts
- fix(build): extend TOP_LEVEL_AWAIT regex for Bun 1.5 error text
- fix(bridge): pin development mode in testing-live-harness
- fix(network-probe): pin development mode
- fix(single-build): pass development option per dev flag
- fix(activation-policy): widen testing activation aliases
- fix(opener): await floating assertion
- feat(scripts): add lint, check:incremental, test --files-from
- chore(ci): pin Bun 1.5.0 in release and proof workflows
- chore(types): bump @types/bun and bun-types to 1.5.x
- docs: update tests-fixes trap annotation

## [0.2.62] - 2026-12-17

### Fixed

- **Scoped filesystem writes, removals, and renames now act only through verified directory handles.** Each parent component is checked with no-follow and device/inode anchors before any mutation, so a parent-directory symlink or junction swap can no longer truncate or create an outside file, delete an outside entry, or redirect a rename. Missing POSIX or Windows backends fail closed.
- **PTY shutdown is bounded and reports cleanup truthfully.** POSIX closes escalate from SIGTERM to SIGKILL across the process group and resolve only after bounded termination, or return `terminal-cleanup-incomplete`. ConPTY close quarantines a stuck reader slot, reaps with zero wait and retryable cleanup, and leaves exit pending until the slot is reclaimed.
- **Overlapping sidecar writes are serialized per child.** A write queue replaces competing `getWriter()` locks so a second write waits instead of failing `sidecar-write-failed`.
- **Shell environment injection hooks are blocked.** The page-supplied environment denylist now covers `LD_AUDIT`, `GCONV_PATH`, `PYTHONPATH`, `PYTHONHOME`, Java option hooks, Git/SSH/PHP/Less/pager hooks, module-path variables, and 19 added names total, with the shell guide table updated.
- **Updater redirect bodies are cancelled.** Redirect responses are cancelled before following or refusing, while the returned final body stays untouched and cancel rejection cannot mask a policy error.
- **Windows tray recovers after Explorer restarts and reports destruction failures.** `TaskbarCreated` re-adds the icon with the cached tooltip, and `DestroyWindow` failure keeps the handle and returns a typed error instead of reporting success.

### Limits

- Windows handle-relative filesystem operations, ConPTY quarantine/reap, and tray recovery rely on source assertions plus Windows CI compile/runtime checks; live Windows UI interaction is not automated on macOS.
- Windows ConPTY close still performs its existing one-time bounded reader join for a stuck reader; subsequent reaping is zero-wait and retryable.
- The POSIX handle backend relies on native libc directory-descriptor APIs; Linux layouts/flags are verified by CI rather than this macOS host.

### Internal

- fix(tray): recover Windows tray icon after Explorer restart
- fix(pty): bound terminal shutdown and quarantine stuck ConPTY slots
- fix(sidecar): serialise overlapping stdin writes
- fix(shell): block loader and runtime environment hooks
- fix(updater): cancel redirect response bodies
- fix(fs): perform scoped mutations through verified directory handles
- fix(fs): use real Windows reparse and traverse flags
- fix(windows): move fs shim buffers off the stack
- test(fs): truncate verified handle in Windows swap proof (#337)

## [0.2.61] - 2026-12-16

### Fixed

- **A pending sleep-prevention request no longer survives a concurrent release.** `sleepAllow()` now waits for an in-flight `sleepPrevent()` before releasing, so a stale held assertion cannot be recreated after the release returns.
- **Multiple Darwin power-event adapters now all receive power events.** One shared callback broadcasts to every adapter's listeners instead of the newest adapter overwriting the previous sink.
- **Repeated sidecar kills no longer leak grace timers.** The previous kill timer is cleared before a new one is scheduled.
- **Darwin notifications wake waiters safely and retire entries without use-after-free.** Completion uses dispatch semaphores with a timeout status, callback and reaper share a lock around entry load, write and free, and late callbacks only touch the parked graveyard entry.
- **Windows tray clicks from a replaced menu are dropped.** Menu generations travel through the shim, FFI, fake and adapter so stale indices cannot fire a replacement row.
- **Windows tray menus no longer block the Bun main thread.** `TrackPopupMenu` runs on a dedicated tray worker thread with a label snapshot and locked click publication.
- **Windows dialog filters always terminate and are bounded.** The shim clears the full filter buffer, writes both NUL terminators on every path, and the plugin rejects specs beyond the buffer limit.
- **Linux tray clicks queued before a menu replacement are dropped.** `shim_tray_menu()` clears any pending click when the old menu is destroyed.

### Limits

- Windows tray menu interaction and dialog picker behavior rely on source assertions and Windows CI compilation; no automated live Windows menu or picker test runs here.

### Internal

- fix(power): wait for pending sleep prevent before allow
- fix(power): share darwin power event sink across adapters
- fix(sidecar): clear previous kill grace timer
- fix(notifications): synchronize completion and entry lifetime
- fix(tray): clear stale click on Linux menu replacement
- fix(tray): drop stale Windows clicks and open menus off main thread
- fix(dialog): terminate and bound Windows filter buffer (#335)

## [0.2.60] - 2026-12-16

### Fixed

- **A login-item change is no longer undone by a concurrent enable or disable.** The remove step ran outside the lock that serialises writes, so a disable could delete the entry a simultaneous enable had just written, or finish after an enable and leave the item off. Writes and removals now queue on one per-target lock, so the final state matches the last mutation.

### Internal

- fix(autostart): serialise removals with the target lock (#333)

## [0.2.59] - 2026-12-15

### Fixed

- **Database queries no longer stall the app.** SQL runs in a worker off the bridge thread, so a long query stops blocking commands and events. The number of open connections and the size of a result are bounded, each with a named refusal past the limit.
- **Window positions and sizes restore reliably at launch.** Restore is serialised with forget, so a save racing a launch cannot overwrite the state being read, and restoring every window keeps going when one of them fails.
- **Repeated string flags take the last value, and arguments after `--` reach your app.** A flag given twice used to be misread, a value that was not a string is now refused by name, and global flags stop scanning at `--` so app arguments are kept.
- **Dialog commands work with no options and refuse malformed filters.** A missing options object used to fail, invalid filters were passed through, and the native cancel call had the wrong arity. All three are corrected.
- **`testing.query` no longer reports transparent elements as visible.** An element with zero opacity or a hidden ancestor was called visible, and a malformed answer from the page was accepted. Malformed answers are now rejected.
- **An interrupted update can be retried.** A swap that stopped part way left the app with no way forward. The updater recovers it, and an install claims its receipt at most once.
- **Closing a page window cleans up its webview, and the native string cache stays bounded.** A page-driven close left ownership unbalanced, and repeated C string lookups could grow without limit. Both are corrected.
- **Reading a long dock badge no longer shortens it, and a download no longer hands back a path that already existed.** A badge read wrote a truncated copy back, a network status check leaked a native array, and the download fallback could overwrite an existing file.
- **A killed sidecar is removed from the live registry.** After kill escalation the dead entry stayed listed, so later commands saw a process that was gone.
- **Windows tray labels, stack frames and terminal output are bounded correctly.** Tray labels over 95 bytes are refused, the stack-frame guard counts each declarator and sums them per function, terminal capacity matches the advertised limit, and output written after exit is drained instead of lost.
- **A failed power call no longer quits the app.** A `sleepPrevent` failure raised an unhandled rejection that exited the process, and a failed power read reported AC power instead of saying the status is unavailable.
- **Bridge events release their listeners when the last subscriber leaves.** Page event listeners and the content-world relay used to stay attached to their transport, so an event could reach a document that had stopped listening.
- **Native adapters compile only through the verified source loader.** A launch could previously pick up an adapter built outside the checked path. The remaining 15 adapters now take the checked path too.
- **Crust Lab retry cleanup no longer logs warnings for targets that are already gone.**
- **Darwin notification strings no longer grow without bound.** The notification string buffer cache kept every distinct title and body for the life of the process. It is now bounded.
- **Concurrent autostart enables no longer collide on one temporary file.** Login-item temp writes are serialised and randomised, so two enables cannot share the same file.
- **Closing a browser surface clears its navigation decision.** Host-window teardown now drops the navigation-policy entry, so page-context references no longer accumulate.
- **A clipboard image read retries when the clipboard grows mid-read.** A read that used to return a truncated PNG now retries and returns the complete image.
- **A failed menu reset keeps the custom menu working.** Menu ids survive a failed reset, and repeated default-menu installs no longer leak AppKit objects.
- **Linux tray menus reject embedded NUL and overlong labels.** Labels with a NUL or over 95 bytes are refused before reaching the native menu, and the byte limit never splits a multibyte character.

### Limits

- One app may hold 16 database connections at a time, and a query materialises at most 10,000 rows.
- Dock badges stop at 255 bytes and tray labels at 95 bytes on both Windows and Linux, without splitting a multibyte character.
- When a string flag is repeated on the CLI, the last value wins.

### Internal

- fix(darwin): stop dock reads, interface leaks and download fallback overwrites (#312)
- fix(updater): recover interrupted swaps and claim receipts before install (#315)
- fix(bridge): detach content-world relay on last unsubscribe (#319)
- fix(darwin): balance page window close and webview ownership (#307)
- fix(cli): reject malformed string flags and keep arguments after -- (#310)
- fix(native): route launch C adapters through the verified source loader (#306)
- fix(window-state): serialise restore with forget and isolate restoreAll failures (#314)
- fix(windows): bound tray labels, frame sums and pty capacity (#316)
- fix(database): bound connections, move SQL off the bridge thread, cap query rows (#317)
- fix(dialog): normalise null options, validate filters and fix cancel: arity (#308)
- fix(bridge): detach page event listeners on last unsubscribe (#311)
- fix(apps): treat absent crust-lab cleanup targets as success (#313)
- fix(sidecar): prune the live registry after kill escalation (#304)
- fix(tray): reject NUL and overlong labels before the Linux menu (#324)
- fix(darwin): bound the notification string buffer cache (#327)
- fix(darwin): keep menu ids on a failed reset and balance menu ownership (#328)
- fix(clipboard): retry image reads when the clipboard grows mid-read (#326)
- fix(native): route remaining adapters through the verified source loader (#322)
- fix(browser): drop navigation decisions on every surface teardown (#325)
- fix(autostart): serialise and randomise login-item temp writes (#323)
- docs: align docs with 0.2.59 behaviour changes (#321)

## [0.2.58] - 2026-12-14

### Security

- **A listing could disclose the size of a file outside the scope.** `fs.list` joined entries to the caller's path textually while reading a canonical directory, so `link/../xlink` passed the check against one directory and stat'd another. A measured run reported 9999 bytes for an entry whose in-scope file was 2 bytes. Entries are joined to the canonical directory now, every entry is scope-checked before any stat, and a blocked entry is reported as `blocked` with no size and no path.
- **The filesystem scope store could be deleted, moved or rewritten by a page.** The guard compared one cached path string, so removing or renaming the directory holding `scope.json` lost every grant, and reading and rewriting it at its new path installed a page-written grant that the next launch honoured. The guard holds the canonical path, the store's dev and inode, and ancestry for mutating commands; the store's temp file moved into a private directory the guard refuses; both writes take `O_TRUNC`.
- **A page could raise any application and squat another application's lock.** `activate` passed a caller pid to `NSRunningApplication`, and `acquire` took a caller lock id, so page content could foreground an arbitrary app or stop another crust app launching. Both answer only for this launch's own id and the pid it recorded from its own lock.
- **A configured CSP could block crust's own bootstrap.** A policy mixing `'unsafe-inline'` with a nonce, a hash or `'strict-dynamic'` passed validation and then ignored the inline client, so `window.crust` never installed and every command failed with nothing naming the cause. Validation resolves the effective script directive and rejects that combination.
- **A warmed store cache answered stale values, and case-only names shared one file.** A second instance never saw a key the first wrote while the file held both, and `Alpha` and `alpha` were one file on APFS with two in-memory views. Reads validate against mtime and size, and a second spelling that folds to an existing name is refused.
- **`fs.stat` and `fs.mkdir` could follow a swap between check and use.** Stat opens with `O_NOFOLLOW` and compares dev and ino against the approved entry; mkdir re-guards the parent immediately before creating. Three residual windows are documented in the code rather than claimed closed.
- **Native extension bindings named libraries nobody compiled.** The compile step named the library after the source file while the bindings used the extension name, so the example could not load. One owner now, and a headless test compiles, generates and imports for real.
- **Extension discovery reported a permission error as zero extensions**, so a build could ship without its plugins in silence. Only `ENOENT` is ignored.
- **Malformed arguments were reported as server errors.** `store` and `database` commands answer `bad-request` for a missing argument, while a real SQL failure keeps its documented typed value.

### Notes

- `mkdir` of the data directory that holds the scope store is refused, including an idempotent one, because that directory is an ancestor of the store.
- Default capabilities are unchanged. These fixes stop page input standing in for identity; they do not narrow what a page may call when the host grants it.

## [0.2.57] - 2026-12-14

### Added

- **Drive a drop target.** `drive.dragEnter`, `dragOver`, `dragLeave` and `drop` dispatch a real `DragEvent` with a `DataTransfer` carrying `File` objects, and answer what the page decided: `defaultPrevented`, the element under the point with its `data-*`, and the file names, so a visual state is assertable without a screenshot.
- **Call a page's own seam.** `drive.eval` runs one expression and answers a JSON value, bounded by the same deadline as every other page script. An app no longer has to ship dev-only controls to be testable.
- **Two limits are documented rather than discovered later.** A directory cannot be synthesised, because no browser API builds a `FileSystemDirectoryEntry`, so a Finder drag stays a human check. And `awaitPromise` polls a settled answer because WebKit refuses a promise as a script result.
- **Why it works the way it does.** The bridge page carries `script-src 'self' 'nonce-…'`, so `eval` and `new Function` are refused inside the page and the expression is compiled into the script source instead.

### Notes

- `eval` answers `{ ok: true, value }` on success and a typed refusal on failure, because the test transport raises any result whose top level is `ok: false`.

## [0.2.56] - 2026-12-14

### Fixed

- **Creating a window at a URL is no longer reported as macOS only.** Seven rows in a real Electron project said `loadURL` on a freshly constructed `BrowserWindow` was `navigation.loadUrl, darwin only`. Creating a window at a URL is `window.create` with that URL, which works on every platform. A receiver analysis now separates a window constructed at the call site from one that already existed, and an undecidable receiver becomes a shim that names both options instead of a confident wrong answer.
- **One call is one row.** A site whose URL could not be resolved appeared twice, once as a shim saying so and once as a map pretending it was resolved. Rows now dedupe on file, line and symbol. Two different calls that happen to share a line both stay, because collapsing them hides a real finding: `webPreferences.partition` beside `nodeIntegration`, or `Tray` beside `nativeImage`.

## [0.2.55] - 2026-12-14

### Fixed

- **A working command no longer reads as partial on Windows.** `crust migrate --check` marked `window.create` and `window.list` as partial there because a sibling command, `window.capture`, refuses, so the report called `BrowserWindow.getAllWindows` "darwin/linux only, partial on win". Support is answered per command now: real or none, with partial reserved for a namespace that genuinely mixes the two.
- **Loading the app's own page no longer maps to a macOS-only command.** `loadFile` and a startup `loadURL` pointed at `navigation.loadUrl, darwin only`, which made the most basic step of a port look macOS-only. Both map to `crust.config.ts` `windows[].url`, which is cross-platform, and only a runtime navigation stays `navigation.loadUrl`.
- Both defects were found by running the published `0.2.54` binary against real Electron projects, so the release that shipped them is the same release that proved them wrong. That check now runs before shipping, not after.

## [0.2.54] - 2026-12-14

### Added

- **`crust migrate --check [dir]`** reads an Electron project and tells you what porting it would take. Every call site it finds is reported as `map`, `shim` or `rewrite`, with the file, the line and the source line, so the answer can be checked instead of trusted. `--json` prints the same for tooling.
- **It refuses by name instead of guessing.** No manifest, no main entry, a main that is a build artefact, a project that already carries crust config, and Electron tooling with no Electron dependency each get a reason and an exit code of 1.
- **A backend target is never confused with a bridge command.** `app.on` and `app.command` are reported as `main.ts` APIs with no platform column, while a bridge command is answered against the plugin registry, so `menu.setAppMenu` says darwin only instead of reading as portable.
- **Discovery follows what real projects do**: preload references, `loadFile`, `loadURL` with a file URL, script tags, HTML imports, directory requires and glob patterns. A pattern it cannot resolve emits one finding that states how many source files were skipped, because a report that silently omits a subtree reads as trivial work.
- **The traps are named where a port would otherwise lose a day**: a CSP meta tag blocks the injected client, since the page policy and the response policy intersect and a static meta cannot carry the per-response nonce; `process.versions` has no chrome or electron string; a `window-all-closed` handler cannot keep the app alive, because crust quits on the last close; Effect RpcServer, electron-trpc and comlink are counted as shims that state how many channels they could not enumerate.

### Limits

- `--check` reads and prints only. It never writes to the target project, and the migrator that would port one does not exist yet.
- Recall was measured against two public Electron samples rather than a large app, so treat the finding list as a floor and not a complete inventory.

## [0.2.53] - 2026-12-13

### Added

- **Modifier drags.** Every pointer verb and `drag` take `modifiers: ["shift" | "meta" | "ctrl" | "alt"]`, with `control` and `option` accepted, and every dispatched event carries the matching `shiftKey`, `metaKey`, `ctrlKey` and `altKey`. Every move of a drag carries them too, so a handler that starts a marquee only with shift held can be driven. An unknown modifier is refused as `bad-request` before any event fires.
- **`testing.scroll` can say where.** `{ at: { x, y }, deltaX?, deltaY?, steps? }` dispatches `WheelEvent`s at the element under that point, three by default, and answers the position after them. A point outside the viewport is refused by name, and `at` with `selector` is refused together so a target is never ambiguous.
- **Both are proved in the gate with negative controls.** A scratch page counts a drag only when `shiftKey` is set and a wheel only when `deltaY` is negative, so a plain drag and a positive wheel must leave the counter at zero.

### Fixed

- **A page-side refusal names the right code again.** `testing-args.ts` was missing `bad-request` from its whitelist, so every refusal from the page surfaced as `handler-error` instead of what it was.

### Limits

- A synthetic wheel does not scroll natively, so a wheel nothing listens for answers an unchanged position rather than moving the page.

## [0.2.52] - 2026-12-13

### Added

- **`testing.pointerDown`, `pointerMove`, `pointerUp` and `drag`, so a drag can be synthesised.** `drag({ from, to, steps? })` presses at `from`, moves ten times with the button held, and releases at `to`; the client form is `drive.drag(from, to)`. Every step dispatches a `PointerEvent` and the matching `MouseEvent`, every move carries `buttons` so a handler that checks it does not ignore the drag, and the target is the element under the pointer at each step. A point outside the viewport is refused by name.
- **`e2e:test` drives a real drag.** A scratch page stays `0` until it sees a press, a move with `buttons === 1` and a release, and the gate now runs that through `crust test` on every change.

### Changed

- **The testing docs and the installed skill name the four verbs**, so an agent that loads the skill sees they exist instead of hand-rolling pointer events.

### Limits

- These are DOM events inside the page. They drive a canvas, a resize handle or any drag-to-reorder, and they cannot drive an OS-level drag onto the window, which would need a real event and would move your cursor.

## [0.2.51] - 2026-12-12

### Added

- **`crust test` runs one plain Bun script against your app and exits with that script's code.** A complete test is three lines in `test.ts` with no imports and no config: `await capture.waitForText("#answer", "hello crust"); await drive.click("#answer"); await capture("main");`. The run sets `CRUST_TEST=1`, `CRUST_TESTING_ACTIVATION=never` and `CRUST_TESTING_SPACE=own`, grants `testing:*` and `window:capture` without a config edit, and restores focus on the way out. `--seconds` is the whole-run deadline, default 120.
- **A driven run keeps its evidence without a log line from you.** `.crust/test/<stamp>-<pid>/` holds `manifest.json`, `app.jsonl`, the runtime's stderr, the test's stdout and stderr, and the generated runner entry; a failing run prints that path.
- **`crust/test` is a package export**, so a file can also `import { connectTestApp }` and open its own connection instead of using the injected `drive` and `capture` globals.
- **`testing.console` now works on both load paths.** The tap is installed at document start of every page crust serves, and `crust/vite` injects it ahead of the client on a `dev.url` page; `console` waits up to 5 s for the document to arrive before answering.

### Fixed

- **A plain project can be tested.** `crust test` refused any app without `dev.url`, which included the scaffold `crust init` writes. The bridge handshake is now published when a launch serves a page rather than only when a dev server is configured, so the plain scaffold drives without a new config key.
- **Ctrl-C during setup no longer hangs.** Config load, extension load, backend resolve, evidence creation and the frontmost capture are raced against the signal and the deadline, so a wedged `crust.config.ts` answers `interrupted by SIGINT` instead of needing SIGKILL.
- **A test run no longer moves your screen when it never activated.** Focus is restored only when the run actually took it; a `never` run records why it skipped.
- **A throwing teardown is written into the manifest**, instead of leaving a clean-looking `survivors: []`.
- **The runtime is its own process group**, so a child it spawned cannot survive teardown outside the census.
- **One failing kill no longer abandons the rest**, settled pids are never signalled, and `--config` outside `--dir` is refused by name.
- **`bun test` no longer races the console tap** and Windows pages get `file://` imports instead of a bare specifier.

### Changed (CI)

- **The startup budget reports `NOT MEASURED` instead of a green or a red it cannot justify.** On GitHub's macOS runners it disagreed with itself: two runs refused at load 16 and 104, while the two that slipped under the gate measured 82 ms and 109 ms against a 50 ms ceiling. The ceiling is unchanged and stays local; CI now says what it did not measure.

## [0.2.50] - 2026-12-11

### Fixed

- **Double-clicking the app in Finder or clicking its Dock icon while it is already running no longer quits it.** A reopen on a window open on another Space used to recreate the configured window, and the duplicate label threw out of the reopen handler and ended the process with nothing logged; a reopen now treats an existing window as open and any reopen failure is reported instead of fatal.
- **The every-window-closed check no longer trusts a bare label list** that can read empty for a window on an inactive Space, so an app with a window can no longer quit itself as "all windows closed".
- **Nothing exits without a line any more.** An uncaught exception, an unhandled rejection, SIGTERM/SIGINT and a refused second launch each write an `app.jsonl` record before exiting, and `app.start` carries `parentPid` and `tty` so a Finder launch is distinguishable from a terminal run.

### Fixed (tests)

- **The off-sweep assertion no longer reads a pid from a stale `.sweep-tmp`**, so a reused pid cannot make it read an activation that never happened.
- **A bare `bun test` no longer runs the vendored upstream clones under `research/*/repo`.** Their files were discovered as crust's own: 944 foreign tests, 72 failures, 39 errors and about 30 seconds per run. `bunfig.toml` keeps that tree out of discovery, and CI behaviour is unchanged because the gate already scoped its own run.
- **`bun test` and `bun run test` are now the same test run.** Only `bun run test` set `CRUST_TEST=1`, which is the flag the `testing` namespace and the activation policy read, so a bare run registered 34 namespaces instead of 35 and spawned children that looked like production. A test preload sets it for every test process.
- **The Butter sweep no longer fronts its own window for its whole length.** It never activates now; the one row that needs a fronted window (`accessibility.elementCount`) runs in its own probe, which holds the front for about a second and restores the app that had it.
- **A probe with activation off cannot activate.** Measured: inactive after the platform start and after the window create, active after the pump, and only the prohibited activation policy keeps it inactive, so the off probe sets that policy.
- **`native-unit` tries every prebuilt candidate** instead of stopping at the first that exists, so a cache shim from another tag can no longer hide the planted library and force a compile of source that is not C.
- **`requestShimAudit` no longer leaks between test files.** It set process state no test could clear, so the first file to ask for the instrumented shim decided whether every later file dlopened or compiled; `resetShimAudit` is the seam.

## [0.2.49] - 2026-12-11

### Changed

- **`app.activate` defaults to `first`.** The app comes forward once, on its first window, instead of every window create raising it; `activate: "always"` restores the old behaviour.
- **A test run consults only `testing.activation`.** The values are `never`, `on-demand` (the default), `inherit` (follow `app.activate`) and `always`; `app.activate` is ignored in a test run, and `none` and `auto` still validate as aliases for `never` and `inherit`.
- **A probe hands focus back even when the app you were in is fullscreen**, and the sweep can no longer raise a window while claiming activation is off.

## [0.2.48] - 2026-12-11

### Fixed

- **`--max-pages`, `--depth` and `--max-bytes` accept a bare number again.** cac parses `3` into a number, so the validator refused the value it had just received; every cap now takes a number or a string, so the documented `--max-pages 3` form works.

### Added

- **The wrap suite carries a regression fixture for the SPA case.** A page at `/battle-draw` whose script fetches `/_nuxt/app.js` at runtime is wrapped and launched, asserting the entry path, the root asset, `origins: ["self"]` and a 200 from the bridge.

## [0.2.47] - 2026-12-11

### Added

- **`crust wrap --site` crawls a whole site.** `--depth`, `--max-pages` and `--max-bytes` bound the crawl, the report names every page and external host it skipped, and `browser.spaFallback` is set so client-side routes serve the shell while a missing asset is still a 404.
- **`browser.spaFallback` is documented** in the config guide.

### Changed

- **`crust wrap` in an empty directory scaffolds the app into that directory**, instead of creating a `<host>` folder inside it.
- **A wrapped SPA hydrates offline.** Root-absolute runtime requests such as `/_nuxt/...` are bundled at the bridge root, and a plain offline wrap keeps `browser.origins` so the app may load its own bundle.
- **The wrapped app is a plain window.** A 28 point grey bar with the app name centred, no tabs, no address field and no gradient; back and forward are keyboard only.

## [0.2.46] - 2026-12-11

### Fixed

- **`crust wrap --offline` no longer crashes on a URL whose last path segment has no file extension**, for example `https://neal.fun/battle-draw`. The page is written as `<path>/index.html` so it no longer collides with the directory that path creates, and a single asset that cannot be written is reported and skipped instead of aborting the whole bundle.

## [0.2.45] - 2026-12-08

### Added

- **`testing.scroll` drives a page's scroll without an input event.** The namespace could click, type, hover and evaluate, but not scroll, so a probe had no way to check that a page scrolls without moving the pointer. It takes exactly one of `by: { x, y }` for a relative move, `to: "top" | "bottom"`, or `selector` to bring an element into view, and answers the position it landed on, so a call that did not move the page cannot look successful. There is no smooth mode on purpose: a smooth scroll returns before it finishes, and the position read back would be the page before the move.

## [0.2.44] - 2026-12-06

### Added

- **`testing.space` puts a probe's windows on a Space no display is showing.** `"own"` moves every window the app opens onto a Space the human is not looking at, chosen by rule from the window's own display, without switching their Space. macOS only; Linux and Windows refuse the key. A window on a non-current Space still paints and captures, so no `prime` and no occlusion hold are needed.
- **A probe refuses rather than measuring a window someone can see.** Two named refusals exist: no Space that no display shows, and a probe window any display lists. Both come with the reason attached, so a run that cannot honour the request says so instead of quietly running on the current Space.

## [0.2.43] - 2026-12-05

### Fixed

- **A capture that cannot produce a picture says so, instead of returning bytes that decode to nothing.** The macOS shim encoded a 1x1 snapshot and answered `ok`, so a caller received a "picture" one pixel wide with no reason attached. A 1x1 or nil snapshot is now refused with a named `crust: ...` reason, which is the contract the reference page already promised. A page with a transparent background, or a vibrancy window, still receives its picture, because a flat bitmap is a legitimate render and the difference is what a caller has to be able to tell apart.

## [0.2.42] - 2026-12-05

### Fixed

- **The vault lock works across processes.** `stronghold`'s read-modify-write lock was a map inside one process, so a second app instance read 35 of 100 entries and answered success. It is now a sidecar lock file created with `O_EXCL`, holding a pid and an expiry, and a reader that finds it waits or refuses instead of reading half the vault.
- **A swapped directory cannot redirect a scoped file open.** `fs` checked the scope and then opened the path, so replacing a parent directory between the two steps escaped the root. The open now refuses a leaf that became a symlink (`O_NOFOLLOW`) and verifies the parent's and the file's `dev`/`ino` against the ones that were checked.
- **`crust doctor` answers on Linux and Windows.** Both platforms answered `unknown-platform` and skipped their own checks; each now reports them.
- **A probe never restores focus to a fullscreen app.** The harness captured the frontmost app and always activated it, which either did nothing or moved the person out of their Space. It now records whether that app was fullscreen and skips the restore when it was.

### Changed

- **The test suite runs in parallel workers, about 18 s instead of 127 s.** `bun run test` uses Bun's worker-process file parallelism, with eight files that touch machine-global state run in their own serial pass. The junit report still covers every file, so `test:no-skips` sees a skip inside a serialised file too.
- **The parity gate no longer opens a Finder window.** The reveal proof answers through an injected fake by default, and the real reveal stays behind `CRUST_PARITY_VISIBLE=1`, which the gate never sets.

## [0.2.41] - 2026-12-05

### Fixed

- **A store file that could not be read is no longer replaced with an empty one.** `store.save()` on an unreadable `store.json` answered `{ ok: true, keys: 0 }` and wrote `{}` over it, because every read error was treated as "the file is not there" and the corrupt-file backup never ran. A missing file is still an empty store; any other read error now answers `forbidden`, the write does not happen, and the file stays byte-identical.
- **An update that cannot restart says so.** `updater.relaunch` and `install({ relaunch: true })` answered `started: true` as soon as `open -n` exited zero, while the old process kept the single-instance lock and the new copy exited without a window. They now answer `relaunch-failed` naming what the caller must do, and `install` still swaps the bundle first.
- **The Windows clipboard stops truncating at 65536 code units.** The shim's scan cap is gone, so the two-pass read returns the whole payload instead of the first 65536 characters with no error.
- **`fs.writeBinary` accepts the numeric-key object its reference documents.** A page's typed array arrives as `{"0":65}` after JSON, and that shape was refused while the docs said it worked. Contiguous indices with byte values are accepted, anything else is still `bad-request`.

## [0.2.40] - 2026-12-04

### Fixed

- **`testing` can reach a browser surface by its label.** Every page command resolved labels through the window table only, so `testing.click({ label: "tab-1" })` answered `unknown-window` for a label `browser.state` resolved fine, and no test could click inside a wrapped page. A window label still wins; a surface-only label now resolves to that surface's web view; a label naming neither keeps the old refusal.

### Added

- **The offline wrap proof now clicks.** `bun run e2e:wrap-offline` launches a real app, opens a surface on a bundled page, clicks its link, and reads the body the surface rendered: 18 assertions, including the click answering `ok`, the URL becoming `/site/item?id=1`, and the text naming the offline copy instead of showing the JSON envelope.

## [0.2.39] - 2026-12-04

### Fixed

- **An unbundled page in an offline `crust wrap` app shows a page, not the machine envelope.** Clicking a link the offline snapshot never saved used to land on `{"ok":false,"error":{"code":"not-found","message":"/site/item"}}`. A document navigation now gets a 404 HTML page that names the path, says the offline copy never saved it, and offers a way back; a `fetch` from a page still gets the JSON envelope, because that caller asked for a machine answer. `bun run e2e:wrap-offline` holds the response shape.

## [0.2.38] - 2026-12-04

### Fixed

- **The address bar in a `crust wrap` app no longer erases what you type.** The chrome re-reads state every 1.5 seconds and repainted the field from the surface URL on every read, so typing was overwritten between two keystrokes and the bar looked like it reset every two seconds. The field now keeps its own text while you are editing it: Enter commits and the poll paints the resolved URL again, and leaving the field without navigating lets the next poll reconcile it. Covered by `e2e-wrap-page`, which waits out the real interval and fails on the old line.

## [0.2.37] - 2026-12-04

### Fixed

- **A click on a same-origin link inside an offline bundle no longer shows a token error.** The link in the wrapped page took the surface to `/site/item?id=…`, which has no extension and no bundled file, so the bridge's extensionless fallback served the app document route and answered `{"ok":false,"error":{"code":"unauthorized"}}`. A path inside a directory that already ships assets now answers a plain 404 and never reaches the document route, so the surface cannot be shown an auth refusal it could never satisfy. Verified by a real click: the surface followed the link, which is also the first evidence that a person's click reaches the wrapped page.
- **The wrap run probe no longer collides with a running app.** It scaffolded an app with a fixed id, so single-instance handed the launch to whichever crust app was already open and the probe never saw a fresh window. Each run now uses its own id, which keys the lock, the bridge port and the state root, so the gate stays honest with the demo running.

## [0.2.36] - 2026-12-04

### Fixed

- **The first click on a window that never became key is no longer swallowed.** macOS refuses activation for a process LaunchServices did not start, so a `crust dev` window stays inactive, and a click on it only attempted activation because a web view does not accept first mouse. The macOS shim now installs `acceptsFirstMouse:` returning yes on the app's page web view and on every surface web view, so that click is delivered instead of discarded. Measured: a posted click arrives while `document.hasFocus()` is false and changes the page's URL.

### Known limit

- **A posted event cannot stand in for a real click inside a browser surface.** With the window not key, `-[NSWindow sendEvent:]` hit-tests the surface web view and the event is still swallowed (measured: `hitView NSKVONotifying_WKWebView`, navigation unchanged), so `scripts/e2e-first-click.ts` reports that case as a failure while its page assertion passes. A real click works once the window is key, which a bundled app gets from LaunchServices and a `crust dev` window gets on its second click. Proving the surface case in CI needs a way to key a window without taking the screen.

## [0.2.35] - 2026-12-04

The scaffolded app starts, looks like an app, and can run with the network off. The release before this one shipped a `crust wrap` whose every app died at its first statement, because packaging never runs the entry.

### Added

- **`crust wrap --offline <url>` bundles the page into the app.** It fetches the page and its same-origin assets at scaffold time into `public/site/`, writes them at their own paths so no reference needs rewriting, and serves them from the app's own origin. Caps are 60 assets, 4 MiB each and 32 MiB total, every skip is named, and a cross-origin asset is reported rather than fetched. A page longer than 8 MiB is refused before anything is written, because a bundle of half a document renders wrong silently.
- **`browser.origins` accepts `"self"`, and a surface URL may be relative to it.** `"self"` means only the origin the bridge validated for the calling document, so a surface can load an app's own bundled page without a second server and without ever being handed a port that another process could take.

### Changed

- **The wrapped app's chrome has a visual identity.** A violet-to-indigo panel, one citrus accent for focus, the New tab control and loading, the active tab as a raised capsule with a coloured glow, spring easing on open, close and switch, a loading shimmer, a banner that slides in, and a click pulse that shows input arriving. `prefers-reduced-motion` keeps the colour and the state changes and drops the movement.

### Fixed

- **A scaffolded app starts.** The template entry used `app` without importing it, so every generated app died with `ReferenceError: app is not defined`, while `crust build` reported success because packaging never executes the entry. Two tests now hold it: one fails naming any template entry that uses a crust export without importing it, and one scaffolds with the real CLI and requires the runtime's window-ready line.
- **A built offline app serves its bundle.** The first design served `public/site` from the working directory, which a compiled app does not have, so it answered 404 for every request and showed a blank surface with exit 0. The bundle is now read from the embedded assets at the app's own origin, proven by launching a built binary from `/` and reading `/site/index.html`.
- **A page over the read cap is no longer half-bundled.** The metadata read keeps its 256 KiB cap and now says the title may be missing when it stops there; the bundle read has its own 8 MiB cap and refuses rather than writing a truncated document.
- **Offline mode fetches the page once**, not twice, so the second read cannot fail after the first succeeded.
- **A probe no longer takes the screen.** Both wrap probes set `testing.activation` to `none`, assert the frontmost app is unchanged, and capture with `window.capture`, which needs no activation.

## [0.2.34] - 2026-12-03

A page becomes an app. `crust wrap <url>` scaffolds one origin into a small crust app with a tab strip, and two surface features make that strip possible: geometry that follows the window, and a way to hide a surface without destroying it. The rest of the release is the native work the previous wave reported but left open, and a popup fix that made the plugin's own refusal unreachable.

### Added

- **`crust wrap <url>` builds an app for one web page.** It validates the URL, fetches the title and icon once at scaffold time, and writes a config naming that origin, a local chrome page, a backend entry and an icon when one was available. A failed fetch degrades to the host instead of failing the command, and `crust build` in the new directory produces an app with no further edits. Flags are `--name`, `--icon` and `--dir`.
- **Surface geometry takes `insets`.** `browser.open` and the new `browser.update` accept `{ top, right, bottom, left }` resolved against the window's content view and re-resolved when the window resizes, so a surface placed under a toolbar stays under it with no page code involved. Absolute `bounds` behaves exactly as before.
- **`browser.update` changes one surface in place**: `insets`, `bounds` or `visible`. Hiding keeps the surface alive, which is what lets a tab switch keep scroll position, form state and history. A hidden surface still answers `state`.
- **The scaffolded app has a tab strip.** One tab is one surface at one label, labels are never reused, switching hides the outgoing surface and shows the incoming one, and the header's measured height is the top inset, re-applied when the strip wraps to a second row.
- **A refused foreign link is visible and deliberate.** A new-window request for an origin outside `browser.origins` is shown in the chrome and opened only when the person clicks it, because remote content can raise that event with any URL.

### Fixed

- **A new-window request now always reaches the plugin, on all three platforms.** Each adapter asked the navigation decision before reporting, so `browser:popup`'s refusal branch was unreachable: a refused link vanished with no event and no explanation. The adapter reports, the plugin decides, and only an allowed URL reaches the system opener.
- **macOS: `clipboard.writeImage` works from the page, not only the server.** The isolated content world posted `{ __crustInvokeBinary: base64 }` as JSON, so a `Uint8Array` argument arrived empty through the injected script. It now decodes the envelope into real bytes and takes the binary invoke route.
- **Windows: a locked clipboard, an empty clipboard and an encoding failure are three different answers.** They all read as empty before, so a caller could not tell a retry from a loss.
- **Linux: a snapshot read that raced a later render says so.** A generation mismatch was reported as a short copy, which reads as a truncated picture.
- **Linux: the dialog wait has a wall clock.** A dismissed panel could hold a command open forever; it now times out by name, and the panel is released before the refusal.
- **Linux: closing libraries clears every pointer its resolvers wrote, not only the handles.** The first pass covered the container part and missed the rest, so `shim_set_margin_end` and pointers in ten other parts could outlive the image they named. Eleven parts now have a reset, called before each `dlclose`, and a test derives the set from the resolver source so a part that resolves without clearing fails instead of shrinking the check.
- **macOS: `window_chrome.c` has a test.** It compiles the real part against a stub runtime and asserts the null guards and the three selectors it sends, where before every send was an uncaught abort if a selector was wrong.

## [0.2.33] - 2026-12-02

The wave-4 security batch: the verified findings from four rounds of external review across the bridge, the native shims, process spawning, storage and the platform adapters. Several change observable behaviour, each is marked **Breaking**, because a fix that closes a hole is a fix that refuses something that used to work.

### Fixed

- **A page can no longer aim another window's commands at a label it does not hold.** `window.close`, `setSize`, `focus` and every other targeted command checked only the capability, not the target, so a window holding `window:close` closed the admin window. The bridge now refuses a label that is not the caller's own with `forbidden` unless the caller holds `window:manage`; every command that names a window is covered, including `navigation.*`, `positioner.*` and `findinpage.*`. `create`, `list` and `label` are exempt, and an app with no `security.capabilities` table is unchanged.

- **`shell-output`, `sidecar-stdout`, `sidecar-exit` and `download:*` reach only the window that caused them.** They were process-wide broadcasts, and downloads reported through whatever `ctx` the last command had cached, so a second window mirrored another window's output and received another window's download events. Each download now carries the context that started it.

- **`database.query` and `database.get` can no longer write.** They were ordinary read commands, so `INSERT … RETURNING` and a writing CTE applied the change and answered rows. Both now check SQLite's own read-only bit on the prepared statement and refuse a writing one with `sql-error`; `REINDEX` is refused too, because SQLite reports it read-only while it rewrites the file. `exec` is unchanged.

- **A database file is private and its path is the one that was checked.** A writable open created the file `0644`; it is now created `0600` and an existing loose file is tightened on open, including the `-wal`, `-shm` and `-journal` siblings a WAL database leaves beside it, which stayed readable at `0644` from an earlier build. A `readonly: true` open does not create or chmod. `ensureDatabaseFile` also returns the canonicalised path and SQLite opens that, so a symlink swapped between the containment check and the open can no longer redirect it; `ATTACH` gets the same path.

- **`fs.remove` and `fs.rename` act on the entry, not the target it links to.** A symlink in scope was followed, so removing it deleted the file it pointed at, even with `recursive: true`, and a symlinked rename destination was written through instead of replaced. Both now `lstat` the final component, refuse a link whose target resolves outside the scope with `outside-scope`, and never use the link as a handle on that target. Removing or stat-ing a path that *is* a granted scope root still works, which the link rule had briefly refused.

- **`updater.check` and `updater.download` cannot run unsigned by accident.** An app with an `updater` section and no `pubkey` accepted a URL plus a matching digest, so a compromised manifest server chose both halves. Both commands now refuse with `invalid-arguments` / `requires: "updater.pubkey"` unless `updater.allowUnsigned: true` is set, and a startup warning names the config when neither is present. **Breaking:** every digest-only updater must add that key.

- **The update digest covers entry type, mode and link target.** It hashed file bytes only, so an artifact whose executable bit was cleared passed the check and failed to run. Directory digests now hash an `f`/`d`/`l` type tag, `mode & 0o7777`, the name and, for a link, its target; links are never followed. **Breaking:** a published directory digest is a different value than before.

- **Update archives are bounded while they inflate, and link cycles are refused as a graph.** A small declared size let a deflate stream allocate past the cap; decoding is now bounded by the remaining budget. Symlink cycles were checked one link deep, so a mutual or branched loop reached extraction; the whole link graph is walked before extraction and before the digest.

- **An abandoned update download is capped and cleaned up.** Receipts grew for the life of the process. At most 8 outstanding receipts are kept, the oldest is evicted with its temp dirs, a process-exit hook disposes the rest, and a crash-killed run's leftovers are swept at the next startup, only this plugin's own `crust-update-`/`crust-extract-` directories under the temp root, and only ones older than a day.

- **Network rule sets are capped.** `network.setRules` accepted unbounded rules and bodies; more than 256 rules or 1 MiB of pattern/body/type text is now `bad-request` naming the limit, checked before the array is walked.

- **Child processes no longer inherit the runtime's environment.** Shell, sidecar and PTY spawns passed a copy of `process.env`, so a child could print the bridge token or the dev handshake path for the page to read. All three now build an explicit environment, `PATH HOME TMPDIR TMP TEMP LANG LC_ALL SHELL USER SystemRoot` plus `envPassthrough`, and scrub the bridge token, dev handshake path and crash-guard token whatever the list says. **Breaking:** `SSH_AUTH_SOCK`, `GIT_*`, `DISPLAY`, `XDG_*`, proxy variables and `JAVA_HOME` no longer cross; name them in `shell.envPassthrough`, `pty.envPassthrough` or `sidecar.envPassthrough`.

- **A spawn that a descendant outlives can no longer wedge the runtime.** `shell.kill` sent one `SIGTERM`, so a child ignoring it held its registry slot; kills now escalate to `SIGKILL`, POSIX children run in their own process group so the whole tree is signalled, and a process-exit listener reaps every live group. `shell.output()` and the sidecar readers now settle on a 750 ms quiet window once the direct child has exited, and the shell record carries `truncated` when an optional ceiling cut the stream short, there is no default ceiling, because a fixed one truncated an honest slow writer.

- **A cancelled or settle-less download no longer leaks its destination name.** The macOS reservation was never released, so a later download could not reuse the suggested name; it is released on settle, failure and cancel. A failed delegate install no longer wedges the plugin, a native start is refused when all 32 slots are reserved instead of overwriting one, and settled rows are capped at 64 with cancelled partials deleted.

- **A sidecar that symlinks out of the project is refused at validation and at build.** The resolved target is folded through `realpath` and checked against the real project root.

- **A page-supplied env can no longer smuggle a Git launch variable.** `GIT_SSH_COMMAND`, `GIT_ASKPASS`, `GIT_EDITOR`, `GIT_SEQUENCE_EDITOR` and the `GIT_CONFIG_*` family are refused even when the host opted in with `env: true`.

- **Dev asset requests cannot read through a symlink out of the root.** Both the configured root and the requested file are canonicalised before the containment check, so a symlinked leaf or ancestor answers `400` instead of serving the outside file.

- **A stronghold entry is bound to its own id.** Entries were sealed without AAD, so two ciphertexts could be swapped and `get` returned another entry's secret. Each field is sealed with its entry id as AAD, `keys` verifies each name against its id, and an old vault is re-sealed in place on first `open`, the file version stays `1`, so an older build still reads the result. A swapped or copied ciphertext now answers `corrupt`.

- **A relative `window.create` no longer uses a foreign window as its base.** The first tracked `http(s)` window was used regardless of origin, so a foreign page could receive the token the plugin appended. A base is accepted only on the bridge origin, or, with no token recorded, on loopback.

- **A programmatic `window.close` revokes that window's document token.** A copied token stayed valid until the 256-mint eviction or bridge stop; the `window.close` command now answers `401` on it immediately, and the process seed survives. A human closing the window from its title bar does not yet revoke it, that path has no command to hook.

- **A navigation or browser surface cannot be hijacked by a label a page claims.** `navigation.reload`, `loadUrl`, `state` and the `positioner.*`/`findinpage.*` commands took a `label` with no check, and `navigation` reattaches the target window's document credential and reads it back through the native URL rather than the scrubbed DOM one, so a page could obtain another window's invoke authority and event stream. Every command that names a window now goes through one table, `browser.*` and `preview.show` take their owner from the credential only (never the page-supplied hint or a fallback), a foreign label answers `not-found`, a new document in one webview replaces the old listener instead of both delivering, and surfaces are released on window close rather than on the next `browser.*` command.

- **An ordinary invoke with a binary argument takes the binary route.** A `Uint8Array` argument was serialised to numeric keys, so `clipboard.writeImage` answering `bad-request`. It now POSTs the bytes directly, and nested `Uint8Array` results, including SQLite BLOBs in `rows[n]`, arrive as bytes rather than numeric-key objects. Cyclic results become `null`, with walks bounded at depth 32 and 20 000 values.

- **A native arm that fails part-way no longer leaves crust's handlers installed.** Crash dispositions are saved at arm time, restored on disarm and rolled back when a later `sigaction` is refused, so a third-party handler present before arm survives.

- **A stalled request body no longer holds an admission slot forever.** `readCappedBody` awaited each chunk with no deadline, and the SSE route sets no idle timeout, so a client that sent headers and stopped kept one of the 32 per-token slots for the life of the process; 32 such requests denied a token and 48 denied the bridge. Each chunk read now races a 10 s idle deadline and the reader is cancelled on a stall, so the slot is released and the call answers `bad-request` rather than hanging. A genuinely slow chunked upload is unaffected.

- **An ownerless private event is dropped rather than broadcast.** `scopedEmit` passed an undefined authority straight through, and an undefined label means "no filter", so a `shell-output` or `download:*` with no owning window reached every window. There is no correct recipient for a private payload with no owner, so the event now goes to nobody; app-wide events are untouched.

- **Superseded capture and find renders can no longer answer a later request.** Four operations shared a ring buffer of ids, so a fifth supersession overwrote an older block's id and a late WebKit completion settled the wrong promise. Each operation now owns its block with the id captured inside it.

- **Owner and reference leaks across the native shims.** Cocoa strings in opener, clipboard, dock, panels, preview, browser load and navigation are released; each notification post gets its own completion entry so a late callback cannot change a later status; a failed browser UI delegate class is disposed; WebView2 completion handlers are isolated per attempt with COM references released on close; a refused Windows preview `SetRect` is reported instead of claiming success; and a dialog path over 1024 UTF-16 units / 1023 bytes is refused rather than returned truncated.

- **macOS window and surface creation are exception-safe.** A window whose raise, content-world install or load threw was left retained and untracked; it is now closed and released with the original error rethrown. A failed surface build tears down whatever it allocated instead of leaking it, and a window whose capture delegate could not be installed now fails to open rather than opening with no deny delegate.

- **Two Linux picks no longer replace each other.** A second chooser destroyed the first and reset the shared status; the native start now refuses with a named error, adapter callers queue with a 120 s bound, each released chooser is unreferenced, and a `keychain:set` of 64 KiB or more is refused instead of stored unreadably. A failed libnotify/GTK symbol load no longer latches permanently.

- **The Windows keychain target no longer collides when a name holds a backslash.** Components are escaped before joining; an existing credential whose name has none keeps its exact old target.

### Changed

- **`crust package --format` accepts only the host's own format.** `--format appimage` on macOS is a usage error naming what the host can build, instead of producing an artefact whose payload cannot exec. No flag means the host's format: `dmg`, `appimage` or `nsis`. The flag is no longer meaningfully repeatable. **Breaking** for anyone cross-building, and the formats guide said it worked.
- **Persisted `fs` scope grants live in the app's own state root.** `scope.json` moved from the shared `…/crust/` to `…/<app.id>/`, and i18n and preview read the same instance. The old shared file is **not** copied across: it is a list of paths with no app attribution, so carrying it would give every app every other app's grants. Instead the first read writes one warning, `fs.scope-legacy-abandoned`, naming both paths and the count, and a grant that is still needed must be re-granted through `fs.scope`. **Breaking** for an app that relied on a grant a user had accepted before the move.
- **Admission control is new.** An invoke over 32 in flight on one token, or 48 bridge-wide, waits 40 ms for a slot and then answers `429 too-many-requests`, before the body is buffered. A burst of 20 is unaffected; a 50-file batch must serialise or retry. There is no `Retry-After`.
- **`sidecar-stdout` gains `stream`, and sidecar output is line-bounded.** The event name and `text` are unchanged; output arrives as whole lines through the same 500-line ring `shell` uses, and `spawn` now runs in the declared binary's directory.
- **`ctx.owner` is the credential-bound window label**, alongside the unchanged page-supplied `ctx.window` hint. Plugins that make ownership decisions should read `owner`.
- **New config keys:** `updater.allowUnsigned`, `shell.envPassthrough`, `pty.envPassthrough` and `sidecar.envPassthrough`, each validated and reported by the config reference.
- **The updater refusal carries the line to add.** `check` and `download` now return a `fix` field alongside `requires`, for a keyless app, `updater: { allowUnsigned: true }`, and `check` still answers it in `error` rather than throwing. An app that cannot edit its own config at least shows its author the exact edit.
- **A failed ad-hoc sign leaves no bundle behind.** `codesign` runs after the staged tree is renamed into place, so a refusal used to leave an unsigned or partly signed `.app` that looked built and that `crust package` would pack. The half-signed tree is now removed, so "a build that reports failure left nothing shippable" holds for signing as well as assembly.
- **A launch warning names the open capability table.** An app with no `security.capabilities` allows every command to every window, so a page reaches `updater:*` whatever the updater section says. One warning (`security.capabilities-open`) is logged at startup naming the two edits; nothing is refused, so an app that predates capabilities keeps working.
- **Docs:** the sidecar, shell, pty, downloads, network, files, database, updater, window and permissions guides, the config, config-rules, errors, CLI, parity and api-updater references, and `SKILL.md` now describe the behaviour above rather than the one it replaced.

## [0.2.32] - 2026-12-01

### Fixed

- **A page can no longer name the label its window is minted for.** `window.create` read the process seed, wrote the page-supplied `label` into the child document URL and appended the seed. A child window is a top-level navigation with no `Origin`, so the bridge minted a document token bound to that label and granted capability authority from the binding: a page with a narrow grant could open a window with a wider one, and a child page could repeat it. Creation now goes through a policy the bridge injects into `window.create` only. A permitted child receives a freshly minted non-seeding token bound to the validated label, and the seed stays on the host path that opens configured windows at startup.

- **A page-supplied `url` can no longer carry a token off-origin.** The scheme and origin checks ran on the raw string, so a leading space, tab, NUL or CRLF made an external URL read as relative and the token was appended to it. The URL is normalised and refused when it resolves off-origin, with a test per character.

- **`shell.kill()` escalates.** It called `child.kill()` once, so a child that ignored `SIGTERM` survived and held its registry slot. It now sends `SIGTERM`, waits a grace period, then `SIGKILL`, the shape the sidecar path already used.

- **`shell.output()` settles when a descendant holds the pipe.** It awaited both readers after the child exited, and a background descendant inheriting stdout or stderr kept the pipe open, so the promise never resolved. It now settles on a no-progress window, every chunk restarts it, both EOFs release it, and flushes a trailing partial line that was previously dropped.

- **Spawned children no longer inherit `CRUST_BRIDGE_TOKEN`.** The shell and sidecar spawn sites passed the whole environment, and both return child output to the page. `childEnv()` copies it, applies the plan overlay and deletes the variable, without mutating `process.env`.

- **Download history is bounded, and cancelled partials are removed.** Every download was kept for the life of the process and `list()` returned the whole map; a cancelled or failed download also left its partial file on disk. The map now keeps at most `MAX_FINISHED_DOWNLOADS` settled rows, oldest first, never evicting an in-flight row. Only a cancelled or failed partial is deleted, a completed file is the thing the user asked for.

### Changed

- **`window.create` refuses an undeclared or over-broad label.** The target must be declared in `security.grants` or `windows[]`, and its grants must be a subset of the caller's. An undeclared label answers `undeclared-window`; one the caller could not hold answers `unauthorized-label`. Both are refused before a token exists, so a create that used to open a window with a label no config declared now rejects. `examples/multi-window` and the window guide were updated for this.

## [0.2.31] - 2026-12-01

First published release of the changes below. `0.2.30` was tagged and never published: its
Windows arm64 build leg failed before any crust code ran, so nothing in it reached users.

### Fixed

- **Quit works with no window open.** With every window closed, the Dock icon did not activate, Dock Quit did not quit, the menu bar's Quit did not quit and Cmd+Q did not quit. `applicationShouldTerminate:` answered `NSTerminateLater`, and AppKit answers that by spinning a nested run loop while it waits for a reply, but the reply was owed by a JS watcher polling on a 250 ms timer, which cannot tick inside the loop AppKit just entered. Deferring to a callback driven by the loop you just blocked is a deadlock, so the delegate now cancels the terminate, records the bit, and JS drives `app.quit()`: `before-quit` and `will-quit` listeners still run first, then the second `-terminate:` answers `NSTerminateNow`.

- **A Dock click with no window opens one.** `reopen` used to record a bit that nothing handled. The runtime now creates a missing window by default, and an app listener still overrides it.

- **A stale `dist/native` shim can no longer be bundled without a word.** After a shim C edit, `crust build` compared the newest shim source against the artefact and silently shipped yesterday's dylib, so a live test measured the old behaviour. It now refuses with `StaleNativeError`, naming the artefact, the newer source and `bun run build:native`; `CRUST_ALLOW_STALE_NATIVE=1` downgrades the refusal to one warning. Versioned `~/.cache/crust/native/<tag>` entries are never compared, so a normal user is unaffected.

- **The Windows arm64 release binary is published again.** The arm64 runner's workspace moved from `C:` to `D:`, and the Bun setup action restored a cache entry whose absolute paths no longer existed, then treated that hit as fatal instead of downloading. Both arm64 workflows now install Bun from the pinned aarch64 archive with the cache disabled, and assert the version afterwards.

## [0.2.30] - 2026-12-01

Tagged, never published. The Windows arm64 build leg failed in the Bun setup action before any crust
code ran, so the release stayed a draft and nothing here reached users; the entries moved to `0.2.31`.

## [0.2.29] - 2026-11-30

### Added

- **A driven run can keep a window rendering without taking the human's front.** With `testing.activation: "none"` WebKit suspends rendering for the off-Space window, page rAF stops and the eval completion never arrives; `window.capture` released its two private overrides before it answered, so nothing held them across a run. `testing.hold { label, ttlMs? }` now takes both the occlusion disable and the composited bit under a label and holds them for a bounded TTL, 30 000 ms by default, 600 000 ms hard ceiling, while `testing.release { label }` lets go early. The hold is harness-only, released on expiry, explicit release, window close and app exit, and refuses in a production bundle before any private call.

- **Hold refusals are named instead of silent or generic.** A duplicate active label answers `duplicate-label` instead of silently extending or re-keying the first hold; releasing an unknown or already-expired label answers `not-found`; a missing `_setWindowOcclusionDetectionEnabled:` answers `occlusion-unavailable` and a missing `_setOcclusionStateIsVisible:` answers `prime-unavailable`, each saying no hold was started. A bad `label` or a `ttlMs` outside `1..600000` answers `bad-request` rather than being clamped, and a caller that did not start the process with `CRUST_TEST=1` gets the bridge's `unknown-plugin`.

### Fixed

- **A never-activated window could starve AppKit of events.** A window that was visible but never fronted read as occluded, so the shim's `-1` backoff branch returned through the drain without dequeuing and even the Dock's responsiveness ping never reached `sendEvent:`; an eval on that window stalled. The pump now dequeues and dispatches events on every tick before it reports `-1`, which still only slows the JS cadence and never skips event service.

## [0.2.28] - 2026-11-29

### Fixed

- **The release publishes itself again.** MSVC leaves an import library and an export file beside every DLL, and the attach step counted what it found instead of selecting the shim, so both Windows legs failed after a correct build and the release stayed a draft. The selector now matches the contract name and ignores `.exp`, `.lib`, `.pdb`, `.ilk` and `.obj`, and `build-native` links into `dist/native/.build/` so the directory means one thing.

### Added

- **Windows ships a prebuilt shim.** `crust-shim-windows-x64.dll` and `-arm64.dll` are attached to the release, built by `cl` with a `.def` generated from the symbol map: measured 124 exports on the published x64 DLL, and `windows-latest` compiles one and `dlopen`s it in the gate.
- **A dispatched Windows proof of the build-time fetch**, so the fetch is executed on Windows rather than inferred: empty cache, no `dist/native`, app pinned to a released tag, then `native: fetched … (win32-x64)`, the DLL beside the exe, the cache entry, and two symbols resolved.

## [0.2.27] - 2026-11-29

### Added

- **`crust build` fetches the prebuilt shim, so a user with no compiler stops compiling too.** Resolution is `dist/native` (developer override), then `~/.cache/crust/native/<tag>`, then the release asset for the pinned tag with its size and digest checked, then the TinyCC fallback. The cache is per version and platform, `0700`/`0600`, and a second build is offline. Every failure prints one reason and falls back; no build fails because the network is down. The build summary says which path it took: `native: fetched v0.2.28 (darwin-arm64)`, `native: cached`, `native: compiled at launch (no artefact)`.

### Fixed

- **Linux arm64 could not link its shim** (`crti.o: No such file or directory`) because `--no-install-recommends` had dropped `libc6-dev-arm64-cross`; the cross libc is now named explicitly, and the shim genuinely needs libc (`dlopen`, `dlsym`, `memcpy`).
- **CL silently ignored `/DEF:`** in its own argument slot, so the Windows DLL linked with zero exports while the command exited 0 and the build discarded the diagnostics. It is now `/link /DEF:` after the source, and a success reports the export count.

## [0.2.26] - 2026-11-29

### Fixed

- **The Windows gate skipped the only test that could catch a broken DLL** when the runner lacked a runnable compiler. The job now provisions MSVC (`msvc-dev-cmd`) and fails if `cl` is missing, so the real-DLL test always runs; the skip paths are gone, and the export check reads a real PE instead of a synthetic fixture.
- **The Windows lookup tests hard-coded POSIX separators**, so `C:/Program Files/…` never matched the loader's `C:\Program Files\…` and one test silently exercised the TinyCC fallback while claiming to test the prebuilt path. Paths are built with `node:path` now.

## [0.2.25] - 2026-11-29

### Changed

- **A released app no longer compiles C at launch.** The native shim used to be built by TinyCC on every start, about 21 ms warm and 99 ms cold, which also required the hardened-runtime entitlement that permits unsigned executable memory. A release now ships a library compiled once in CI, and the app loads it from `Contents/Frameworks` with no compile and no write-or-execute exception. Measured on this machine: the same 87 shim symbols from the bundled library, from a development artefact in `dist/native`, and from the TinyCC fallback, so nothing downstream can tell the routes apart.
- **A checkout still compiles, because that is the point of a checkout.** The lookup is beside the executable, then `dist/native`, then TinyCC, so cloning the repository and running it needs no toolchain. A file that exists but will not load is a loud error naming the path, never a silent fall back to compiling, because a broken shipped artefact must not be masked.

### Added

- **`bun run build:native`** compiles the shim for the host into `dist/native`, and the release workflow produces the same artefact for macOS arm64 and x64, Linux arm64 and x64, and Windows arm64 and x64. The build verifies that every symbol the runtime binds is exported before it can ship, which caught a Windows link that produced a DLL with no exports at all.
- **`scripts/probe-shim-origin.ts`** prints which route a process took, so the difference is observable instead of inferred:

```json
{"origin":"bundle","path":"…/Contents/Frameworks/libcrust-shim-darwin-arm64.dylib","bytes":72720,"symbols":87}
{"origin":"compiled","durationMs":51.49,"symbols":87}
```

- **Windows and Linux get the same lookup**, with `crust-shim-windows-<arch>.dll` and `libcrust-shim-linux-<arch>.so`. The Windows shim had the same shape as the others: 41 C parts compiled at launch, with its Win32 and WebView2 bindings resolved by `LoadLibraryA`/`GetProcAddress` in C, so moving the compilation out of the launch path changes when the code is built, not how it binds.

### Fixed

- **The hardened runtime entitlements are now conditional.** An app that ships a prebuilt library never compiles, so it no longer carries `com.apple.security.cs.allow-unsigned-executable-memory`; an app that compiles at launch still does. The same app, signed either way, is not worse off: the exception is granted only where it is used.

## [0.2.24] - 2026-11-29

### Fixed

- **The published package shipped internal documents, including the security review reports.** `package.json` listed the whole `docs` directory, so every install carried 548 files of design notes, plans and `docs/reviews/hunt-22`, reports describing vulnerabilities that were found and fixed, with reproductions. The package now ships `src` (without tests), `templates`, `README.md` and `tsconfig.json`, which is the set the runtime and the `@/` imports actually need. Packed size drops from 1410 files / 5.87 MB to 855 files / 3.15 MB, and the tarball from 1.79 MiB to 910.7 KiB, verified by `verify:package` (45 checks) running `crust --help` and scaffolding from the installed tarball.
- **A release could open its Homebrew tap PR before the Linux binaries existed**, so the formula carried the previous release's Linux hashes and every `brew install` on Linux failed a checksum until someone refreshed them by hand. The release now waits for both Linux assets, reads their digests from the API, and opens the single tap PR once with all three hashes correct; if the assets never arrive it fails loudly and opens nothing.

### Added

- **Homebrew on Linux.** The tap formula gained an `on_linux` branch that installs the standalone binary for arm64 and x64, so `brew install JeffreyJYZ/tap/crust` is the same command on macOS and Linux.
- **A Scoop bucket**, `JeffreyJYZ/scoop-bucket`, with a portable manifest, both architectures, `depends: bun`, and a daily `checkver` workflow so `scoop update crust` tracks tags without anyone editing the manifest.

### Changed

- **The README leads with the quickstart and a feature table** instead of a star ask and design prose, and documents the platform gaps per row rather than making a reader find them.
- **`SKILL.md` names `no-picture` beside `no-completion`**, so an agent writing a capture path sees both refusals and does not treat `ok: true` as proof that a page drew anything.
- **The capture probe measures what it claims**: its condition is the composited bit now, not whether the probe window sits on the active Space, because a real run showed a view suspended while `onActiveSpace=1`. When the bit says "never composited" but an un-primed capture returns real pixels anyway, it refuses with `nothing to measure` instead of claiming a pass.

## [0.2.23] - 2026-11-26

### Fixed

- **`window.capture` answered `ok: true` with a solid-colour PNG when the view had never composited**, so a caller saved a grey rectangle and reported a successful screenshot. That state used to answer a named `no-completion` error, which was worse-behaved but honest; it now answers `no-picture` and names both remedies (show the window, or `prime: true`). The refusal is decided by platform state, not by the pixels: a flat image is refused only when the view also reports it never composited, so a page that legitimately draws one colour is untouched.
- **A crash guard could exit without recording a crash**, which is exactly when a crash record matters most. `runtime-crash-guard-watch.ts` treated an unreadable process start time as pid reuse, so under load, a child dying between `alive()` and `ps`, or `ps` failing to fork, the guard ended quietly with no record. It now ends a watch only on a genuinely different start time, rechecks liveness after the identity probe, and retries an unreadable identity. Measured by slowing `ps` by 250 ms: the old code timed out 1/1 at 15.6 s, the new code passed 10/10 under 24 CPU hogs plus the same slowdown.
- **The dogear end-to-end test could lose its save-panel step under load.** The page fired its step log without awaiting the write and then reported `done`, and the harness kills the app on `done`, so the line was still in flight and vanished, failing five assertions of which four were consequences. Reporting now resolves only after the terminal write; a check cannot answer before its line has been delivered.

### Changed

- **The fullscreen capture probe measures the right thing.** Its condition no longer keys on the probe window being off the active Space, a real run showed that view suspended *while* `onActiveSpace=1`, so Space membership was a coincidence of the launching arrangement, not the cause. The condition is now the state that actually matters (the view never composited), and when the proxy says "never composited" but an un-primed capture nonetheless returns real pixels, the probe refuses with `nothing to measure` rather than claiming a pass.
- **Probes that launch a GUI app are covered by the focus-classification total**, so a new harness cannot silently escape focus restoration.

## [0.2.22] - 2026-11-25

### Fixed

- **A window WebKit never composited still could not be captured, and `ignoreOcclusion` alone could not save it.** `0.2.21` stopped WebKit suspending a view; it cannot wake one that has already stopped compositing, and a real caller proved the difference: the flag arrived (`bytesIn 102` against `79` for a bare call, and the page logged the probe reason) and the capture still answered `no-completion` after 5000 ms. Every public route was then measured and is dead: `orderBack:`, `alphaValue` 0.01, a 1×1 on-screen window at alpha 0, `-[NSWindow display]`/`displayIfNeeded`, an occlusion hold taken before the page loaded (4002 ms fail against a 4006 ms control), and detach-snapshot-reattach (no png, and it dropped `firstResponder` 1 → 0). The positive control is the finding: a window on screen at (20,20), 120×90, alpha 1, ordered front, never sets the composited bit (`occlusionState` stays 8192) because the app never activated. Only setting that bit makes the capture answer, 17 ms instead of a 5 s timeout.
- **`window.capture { prime: true }`** sets the composited bit through the private `-[NSWindow _setOcclusionStateIsVisible:]`, captures, and restores on every terminal path including timeout and supersede; two probes in one process cannot fight over it because the bit is ref-counted by one owner. It is **harness-only**: `NODE_ENV=production` or a bundle without the shim sources answers `prime-unavailable` before anything is sent, so an installed app cannot raise itself above the user's windows. Absent or `false` leaves today's behaviour untouched, and a non-boolean is `invalid-value` rather than being coerced.

### Changed

- **The docs stop implying `ignoreOcclusion` is sufficient.** It is necessary for a view WebKit is about to suspend and useless for one already gone, the measurement that separates the two is recorded, and the remaining public options for a caller are named honestly: capture early, activate the app, or show the window.

## [0.2.21] - 2026-11-25

### Fixed

- **`window.capture` could not photograph a window WebKit had never composited, and said nothing useful when it failed.** WebKit suspends the page for such a view and never calls the snapshot completion handler, so the capture waited out its 5000 ms budget and rejected with a bare timeout: no picture, no reason. That is exactly the state of an automated probe while the user works in a fullscreen app, its window is on another Space, so it never draws, so every programmatic screenshot failed precisely when someone was fullscreen. The failure is now named (`no-completion`, and `no-picture` for an answer without a bitmap), and automation that must capture in that state can pass `ignoreOcclusion: true` to disable WebKit's occlusion detection for that one capture and restore it afterwards. Verified against the measurement that the `createPDF` print path is not an alternative, its completion stalls in the same state.
- **The occlusion override is owned in one place.** `_setWindowOcclusionDetectionEnabled:` is a void setter with no getter, so no caller can restore the prior state; crust now ref-counts its own holders per webview, which means a capture taken during a `crust perf record` run leaves the profiler's setting alone instead of switching detection back on mid-run and scoring every later frame against a suspended renderer.
- **`browser.capture` shares the capture unit**, so both surfaces answer the same named statuses; a parity test pins that, because a later refactor that splits the two paths would otherwise reintroduce the gap in one of them only.

### Changed

- **A probe's measurements about window compositing are now recorded as tests and a script**, not prose: an eval stalls only when the window was never composited (the page keeps a nominal heartbeat and its clock keeps pace, so this is completion delivery, not CPU or suspension), `occlusionState` bit 2 is the lever rather than `isOnActiveSpace`, and a window that rendered once captures fine after it stops being visible.

## [0.2.20] - 2026-11-25

### Fixed

- **A testing eval reported a starved page as a lost answer.** The 4000 ms budget counted pump progress alone, so on a loaded runner the pump ticked steadily while WebKit ran a page it considers hidden at low QoS: one `console` command answered **22 seconds later with the correct payload** and was reported as `crust: the page did not answer within 4000 ms`. The budget is now 30 000 ms of wall time behind a pump gate, a starved runner pauses the deadline, a slow page's late answer resolves, and a page that never calls its completion still fails naming the id it waited on. `window.crust.hide()` is a supported state, so this reached users, not only the CI runner.
- **The timeout diagnostic measured visibility and reported it as liveness.** `frames` is a rAF counter, and rAF never fires for a hidden page, so `frames=0->0` read as a dead page when it meant a hidden one; it is now labelled a visibility signal, and `visibility` (`document.visibilityState`) plus a non-rAF `setInterval` heartbeat distinguish throttled from dead. `waited=[…]` also printed an empty list while a waiter was live, because the timeout path forgot the id before listing the survivors.
- **A completion with no waiter vanished.** `deliver()` returned silently on an unknown id, so a mismatched or late completion was indistinguishable from one that never arrived; it is now counted and reported as `crust: dropped completion id=… elapsed=… waited=[…]`, which is what separated this defect's real cause (`late`) from four rounds of the wrong one (`lost`).

## [0.2.19] - 2026-11-25

A defect wave across packaging, authority, containment, runtime, shim and CLI. Every fix below came with
either a test that fails when the bug is reintroduced, or a stated reason runtime evidence was impossible.

### Added

- **Opt-in native ownership audit.** `CRUST_SHIM_AUDIT=1` (or `-DCRUST_SHIM_AUDIT`) in a checkout reports per-unit retain/release balance and fails the gate on imbalance. A shipped app cannot be audited this way, and the docs say so rather than leaving a switch that looks reachable.

### Fixed

- **Package signing could notarize a bundle whose own sidecars were unsigned**, and NSIS failed on nested sidecar paths. Sidecars are Developer-ID signed before the app, `--timestamp` applies to that path only, verification is `codesign --verify --deep --strict`, and NSIS creates the parent directory first. (#67)
- **A page could mint a bridge token bound to another window's label.** `window.create` binds the mint to the native label (escalation answers `403`), the bridge `Location` is absolute so a token cannot travel off-origin, and `withToken` compares decoded keys so `%74oken=` cannot shadow the seed. (#68)
- **`fs`, `i18n.load` and SQLite could reach outside their configured root.** `ATTACH`, `VACUUM INTO` and `load_extension` are refused, `fs` operates on the path it validated rather than the one it was given, and `i18n.load` respects scope. Compiled apps also stopped serving `cwd/public`, and asset symlinks are refused rather than silently skipped. (#71, #77)
- **A failed `class_addMethod` left a wedge in the Objective-C class table**, so the runtime delegate could never be rebuilt. All four units now dispose their class pair on every failure path, naming the selector, 13 branches proven against a fake runtime that refuses a reallocation while a pair is live. (#84)
- **Linux wrote native sources into a shared directory and leaked a window slot.** A 0700 per-user directory with `lstat` refusals, a preflight symbol list derived from the shipped C, the 33rd window refused instead of overwriting, and policy handlers installed before the first load. (#70)
- **Inherited `Object.prototype` names were treated as commands.** `constructor` and friends now answer as unknown commands with a 4xx, server faults are 5xx rather than 4xx, `typedHost` stops reporting a ctx it does not have, and crash records are validated at the disk boundary. (#72)
- **Lifecycle races:** autostart argv, quit events that never reached the page, a non-atomic single-instance lock, dropped stronghold commits, and a deep-link throw that could leave a half-started app. (#75)
- **Shim ownership:** `WKContentWorld` retained against the pump's drain (the one use-after-free), tray/menu/find/announce releases, AX focus checked rather than assumed, `menu.read` walking every level, `trusted` distinguishing a missing grant from a compile failure, and an eval slot that could cross-talk between requests. (#76)
- **Leaks and forged log lines.** `runCommand` cancels its deadlines (512 ms → 24 ms hold), the log mirror cannot be forged by page text, `seed`/`sid`/`keychain` are redacted, and one 2000-char page cap keeps a visible `…`. (#79)
- **`invalid-title` overloaded `invalid-label`**, so callers could not tell a bad label from a bad title. It has its own code, mapped to 400, documented in four places. (#80)
- **The profiler punished honest results.** The sampler window now prunes, each sample uses one clock, the recorder exits on a signal, a static page is no longer called a stalled one, a covered window is recorded as occluded rather than idle, and `perf diff` writes failures to stderr with exit 1. (#69, #74)
- **Smaller fixes:** Windows tray menu newlines, CLI `$` substitution, cursor idempotency, multi-cookie redaction, and single-file `dist/single` output cleaned before a successful write. (#77, #81)

### Changed

- **Dev tokens are documented as a preview, not a boundary.** Under `crust dev` a page selects its bridge token with `?window=<label>`, and any page can name any label: the navigation carries only that query, Vite's transform context exposes no request identity, and the handshake has no grant sets, so no server-side binding exists to enforce. "Dev is not a boundary" is now stated in the dev and permissions guides, with "test the built output, not the dev server" as the consequence.
- **Six assertions that could not fail now fail when the bug is reintroduced**, proven by disabling `reapChildren()` and finding four live children plus four leaked dirs, then zero. (#82)
- **The live-page test skips with a stated reason** when `_setWindowOcclusionDetectionEnabled:` is absent, instead of asserting a private WebKit selector exists on every runner; the skip is allowlisted with its reason. (#85)

## [0.2.18] - 2026-11-25

### Fixed

- **A recording taken while the window was covered reported the app as idle.** WebKit suspends a fully occluded window's rendering, correct for battery, and it means a run during which the recorder's window was covered produced `fps 0` for every window after it, indistinguishable from an app that genuinely idles. Re-applying the occlusion selector on each tick does not revive a renderer WebKit has already suspended, so the honest answer is to record the fact: samples now carry `occlusionStates`, `occludedWindows` and `occlusionTransitions`, `diff` marks the field informational, and those windows are no longer scored as idle. Measured on a 10 s animated run: occluded at 4 s gave `framesDrawn` frozen at 215 with occlusion `8192`; with the window left alone, `framesDrawn` grew 120 → 450 with occlusion `8194` throughout. A static page still reports `fps 0` with `idleWindows 9`, so "idle" and "covered" are now different facts in the file.

## [0.2.17] - 2026-11-25

### Fixed

- **`crust perf record` refused every run longer than one sample window.** The guard treated a page that had finished drawing as a stalled one: `!advanced` on a cumulative `framesDrawn` counter and `fps === 0` both punished a static page, so `--seconds 2`, `3` and `10` all exited 2 with `renderer stopped drawing` while `--seconds 1` worked. That is the difference between a profiler you can use and one you cannot. The one failure the recorder now owns is **the renderer never painted in the whole run** (`samples.some(s => s.frame !== null && s.frame.framesDrawn > 0)`); a page that painted and then went idle is a valid measurement, and `frame.idleWindows` in the file says so rather than being silently averaged away. `diff` shows it with a direction, so an idle-heavy run cannot be mistaken for a slow one.

### Changed

- **Docs audited against the shipped code, and 14 claims were wrong.** The worst was an invoke example that looked right and did nothing: `crust.invoke("perf.overlay", { … })` resolves as an *app* handler and answers `unknown-command`, because the page half takes `invoke(plugin, command, args)`. Both examples now read `crust.invoke("perf", "overlay", { enabled: true })`, proven against the real adapter. The before/after table had pairs of numbers taken from different measurement passes; it now carries per-row provenance to the review file each number comes from, and the CPU claim the review killed is gone rather than kept because it was flattering. Startup arithmetic was corrected from 40 ms to the like-for-like 72 ms, and the previously undocumented `--format json|text`, the text headline shape and the accepted `--app` shapes are now documented.

### Tests

- The live-page test no longer flakes the macOS gate. It builds its window off every display, which WebKit treats as occluded, and a suspended renderer never services the evaluate callback, the page was booting `visibilityState: hidden` with zero animation frames on every run. It now applies the private occlusion selector before the first evaluate (the same remedy `scripts/perf/in-process.ts` uses), proved 10/10 under four CPU hogs. The 10 s deadline I had raised to paper over it is reverted to 4 s, because a page that never answers should be reported promptly.

## [0.2.16] - 2026-11-25

### Fixed

- **`createPerfPlugin` was not exported, so no published app could mount the profiler's runtime half.** The plugin, the collector, the overlay and the CLI all shipped, and `crust/plugin` answered `createPerfPlugin: undefined`, because `src/plugins/barrel-system.ts` never re-exported it. Measured against an installed `0.2.15`, not inferred: `import("crust/plugin").createPerfPlugin` is `undefined` and the module exports no `perf` name at all, so every `perf.sample` call refused with `requires: "perf plugin mounted"` and the overlay had no runtime half to read. The barrel re-exports `createPerfPlugin`, `OverlayArgs`, `OverlayResult` and `PERF_REQUIRES` now. This is the same class as the `0.2.14` packaging break: the tree was green because tests import `./perf` directly and never go through the entry an app uses.

### Added

- **Three guards, each observed failing before the fix.** A unit test mounts the plugin over a fresh collector and requires `perf.sample` to answer with `frame: null` instead of refusing; a name check fails when `crust/plugin` is missing a plugin an app mounts; and `verify:package` now packs, installs and *mounts* from the tarball, it reports `FAIL … not exported: createPerfPlugin` without the export and `PASS createPerfPlugin mounts from the installed package and perf.sample answers` with it. The same phase also asserts `crust/perf/overlay` exports `mountOverlay` and `MARKER` from the installed copy, taking the check count to 45.

## [0.2.15] - 2026-11-25

### Fixed

- **`0.2.14` shipped a CLI that could not start from an installed package.** Three files under `src/cli/perf/` imported across into `scripts/` (`perf-native.ts`, `conditions.ts`, the command runner), and the published package ships only `src`, `templates` and `docs`. So `brew install JeffreyJYZ/tap/crust` then `crust --version` died with `Cannot find module '../../../scripts/perf/perf-native.ts'`, every command, not only `crust perf`, because the specifier is resolved when the CLI loads. The helpers now live under `src/cli/perf/`, and `scripts/perf/*` re-exports them, so there is one implementation and the shipped set is self-contained. Installs from the git tag (`bunx github:JeffreyJYZ/crust#v0.2.14`, `bun add -g …`) were unaffected because they carry the whole repository.

### Changed

- **`verify:package` is now a release gate.** It packs the tarball, installs it into a temp consumer and runs `crust --help`, the surface a user actually receives. `0.2.14` passed `check`, `test` and `skill:check` and still shipped a broken package; the check existed but nothing tagging a release ran it. `scripts/release/gate.ts` now aborts before any bump, tag or push when it fails, proven by a sabotage run that exited 1 with no tag and no version change.

### Added

- A guard test in `src/cli/build/shipped-imports.test.ts` fails when any shipped module under `src/` imports a path that leaves `src/`, so this class cannot return silently. It failed on the pre-fix tree with the three offending lines and passes after.

## [0.2.14] - 2026-11-25

### Added

- **A profiler, in the app and on the command line.** `perf` is an opt-in plugin (`createPerfPlugin()`) over one runtime collector: `perf.sample()`, `perf.frameReport({ fps, p50, p95, worst, longTasks, framesDrawn })`, `perf.overlay({ enabled })`, `perf.sinks` and `perf.reset`. Frame statistics come from the page because only the page sees its own `requestAnimationFrame` deltas, and `sample().frame` is `null` until a page reports, an occluded window draws nothing, which is a different fact from a slow app, so it is never reported as `0 fps`. The collector costs **+0.0195 µs per invoke** with every sink off against a 0.0034 µs same-arm control, with zero added clock reads.
- **`crust/perf/overlay`.** `mountOverlay()` and `MARKER` had no supported import; an app could only reach them by a relative path into `src/`. The subpath re-exports them, and a test proves a production build carries zero markers, the same failure the native adapters had before `crust/native` existed.
- **`crust perf record` and `crust perf diff`.** `record` launches a built app with the sink on, writes one sample per second, disables window occlusion detection in its own launch path (without it an unfocused app records 0 fps), and exits 2 with no file when nothing was drawn. `diff` prints per-field deltas with a direction per field and exits 1 on a real regression: `frame.p95 17.00 -> 25.50 (+50.0%, tolerance 5%, lower is better)`.

### Changed

- **The macOS pump no longer waits inside AppKit on every tick.** It handed `nextEventMatchingMask:untilDate:inMode:dequeue:` a 4 ms deadline 41 times a second, so the JS thread was blocked **6.84 ms of every 16 ms** before the page got a turn. A `nil` deadline and a 0.25 ms run-loop slice bring that to **0.78 ms**, with 54 ticks/s, idle CPU down from 1.7% to 0.7%, and an occluded window pumping at ~13 ticks/s instead of ~40. Same-tree A/B: frame p50 **22 → 17 ms**, p95 **24 → 18 ms**, arms non-overlapping against a 0 ms control spread. fps did not move outside its spread, so this is frame-time consistency rather than throughput.

### Docs

- A performance page states the measured before/after, lists what measured as noise (every webview flag tried, invokes at 200/s, a 30 Hz event stream, the 1 MB payload path), and gives the honest comparison: Tauri's advantage was its native event loop, not its IPC, and Rune's smoothness is partly unreachable while the UI is a system WebView. `SKILL.md` documents the opt-in namespace and both CLI verbs.

## [0.2.13] - 2026-11-22

### Added

- **`crust/native/<platform>`: the native adapter factories, as literal static exports.** An app that mounts its own native set (a custom menu, notifications, its own keychain) takes the plugin factories from `crust/plugin` but had no supported way to get the platform adapters, so apps reached into `node_modules/crust/src/platform/...` or resolved the package with `import.meta.resolve("crust")`. The second never survives `bun build --compile`: inside a binary the package root is `/$bunfs/root`, where no `package.json` exists, so the resolve throws and a loader that catches it answers `undefined` for every adapter, the picker then returns `null` in 0 ms and the menu installs nothing. `crust/native/darwin`, `crust/native/windows` and `crust/native/linux` each re-export only their own platform, so a compiled bundle embeds exactly the set it can run and a Windows build carries no AppKit. There is no bare `crust/native`, which would have to resolve one platform's modules on every host.
- **A plugin declares the native half it needs.** `PluginDefinition.native` is `{ requires, available }`, and the registry writes one `error` line at startup naming every namespace whose adapter is missing, once per distinct set. A built app with no native half now says so instead of failing every later call in silence.

### Fixed

- **`shortcut.isRegistered` and `shortcut.list` refused nothing.** With no adapter they answered `false` and `[]`, indistinguishable from an empty registry, so an app could believe a hot key was unregistered or that none existed. Both answer `not-implemented` with `requires: "RegisterEventHotKey"` now, and the nine plugins that already refused per call are unchanged.
- **A keychain refusal names the failing OS call.** A present adapter that refuses no longer answers only "the OS keychain refused": the message carries `SecItemAdd`/`SecItemUpdate`/`SecItemCopyMatching`/`SecItemDelete` on macOS and `CredWriteW`/`CredReadW`/`CredDeleteW`/`CredEnumerateW` on Windows, and a test pins that nothing on the keychain path writes a secret to a file. crust never had a `0600` fallback; the one observed came from a consuming app's own store, and the guide says so.

### Docs

- `site/public/SKILL.md` and `reference/api` document the three native subpaths with the import each platform writes, and why the resolved-package trick cannot work in a compiled bundle.

## [0.2.12] - 2026-11-21

### Security

- **A pinned `updater.pubkey` now requires a signature, before any fetch.** With only a digest, a server that answers both the manifest and the artifact chose both halves, so an unsigned build installed unchecked. `download` refuses with `requires: "signature"`, `install` inherits the gate, and a signature with nothing pinned is refused too. A pinned and a manifest key are compared as bytes, so two spellings of one key cannot disagree.
- **`shell.allow` warns when the list permits an execution-capable binary**, `awk`, `find`, `xargs`, `tar`, `git`, `npx`, `npm`, `make`, `sudo`, `ssh`, `powershell`, `cmd`, `busybox`, version suffixes included. An allowlist that can run arbitrary code through a permitted tool was validating with no warning.
- **A custom `security.csp` can no longer route around the nonce guard.** The validator resolves the effective inline-script directive the way a browser does, `script-src-elem`, then `script-src`, then `default-src`, independent of order, so a second spelling that would block the bootstrap is refused with the directive named. `script-src-attr` governs event handlers, not inline `<script>` blocks, and is not treated as a gate.
- **`browser.origins` now gates every committed navigation, not only the first.** All three platforms consult `onNavigate` on a click, a scripted `location =`, a redirect hop and a `target=_blank` handoff; a refused commit leaves the surface on its previous page and reports nothing to the page. The darwin runtime also passes a `WKWebViewConfiguration` now, so the `crust-net` interception handler installs at all, it had never been wired in a built app.
- **The dev handshake moved out of the served root.** Per-label tokens written to `<project>/.crust/dev.json` were fetchable by any dev page, which turned a `main` token into every other label's; the file now lives in the OS temp dir behind `CRUST_DEV_FILE`, and `server.fs.deny` refuses `.crust/**` anyway. The Vite child is passed the path explicitly rather than inferring it from its own `cwd`.
- **Paths from config are contained**: `logging.dir`, `build.assets` and `app.icon` refuse a climbing or absolute path, `browser.origins` refuses credentials it would silently drop, and duplicate `windows[].label` fails at startup instead of at window creation.
- **Update and keychain boundaries hardened**: a zip entry below a symlink is refused in any order, an entry's declared size bounds the inflate and the running total, Windows keychain targets refuse a backslash, and Linux refuses a secret containing NUL instead of truncating it.

### Changed

- **`stronghold` is now per app.** It used to live at `~/Library/Application Support/crust/stronghold.json` for every crust app on the machine (or `$CRUST_DATA_DIR/stronghold.json` when that override is set). The legacy file is **not migrated**: its entries are keyed by service and account with no app identity, so attributing one to any app would preserve the cross-app leak this change closes. A secret stored before this version must be set again in the app that owned it. On the first launch that creates a per-app vault while the legacy file still exists, crust writes one `warn` line naming both paths.
- **Stronghold writes are serialised across plugin instances**, so two handles over one vault no longer drop entries while both answer `ok`.
- **`typedClient` split the two calls it used to conflate**: `invoke` targets `app.invoke` and keeps a string input as data, `invokePlugin` splits a dotted `plugin.command` map key. A dotted name alone cannot say which half owns it, so the wrapper no longer guesses.
- **A macOS preview failure is `preview-failed` with the reason**, not `not-implemented` with `requires: "QLPreviewPanel"`, the panel was present, the call failed, and the two are different answers.

### Fixed

- **`app.quit()` emits `before-quit` and `will-quit`.** Both quit paths share one sequence behind a first-caller quitter, so a `window-all-closed` listener that calls `app.quit()` cannot start a second quit while an async save-on-quit is still running, the data-loss path the docs promised did not exist.
- **Single-file detection uses Bun's own parser.** A regex literal above `export default` used to make the character scanner answer false, so `buildPage` skipped the React mount and the window opened blank with no error. The `crust-security:` pragma now only fires from a real comment, never from prose in a `<pre>`.
- **`crust dev` no longer restarts on an asset write.** The frontend-extension guard was gated on `dev.url`, so a project with no dev server restarted on every PNG and rotated the bridge token; the guard is unconditional and `dev.ignore` covers output it cannot know. `singleInstance.id` names the lock, and a dev run gets a project-derived id, so a probe no longer raises the app the user has open.
- **A failed build leaves no partial `.app`.** Assembly is staged and renamed atomically, and `crust package` and `crust doctor` refuse a bundle without a plist and an executable instead of certifying it. Repeated boolean flags (`--sign --sign`) no longer drop a stage, and `doctor` resolves `bun` on `PATH` rather than assuming it.
- **`pty` lifecycle is honest.** A naturally exited terminal is closed and pruned so `list()` stops listing it, Windows no longer fabricates `exitCode: 0` for a `close`, data is bounded per tick with a high-water mark instead of an unbounded drain, and `write` counts UTF-8 bytes as documented.
- **`testing` stops certifying what it did not observe.** Eval results carry a request id and a per-label queue, so a timed-out script cannot settle the next command and a hung eval on one window cannot block another; `click` answers `clicked`/`verified` from an event it saw; fake DOM answers carry `fake: true`; `waitFor` reports the real elapsed time.
- **Logging cannot be flooded or leak a secret**: page-supplied fields are capped and marked truncated, `stack` lines go through the same redaction as messages, `jwt`/`auth`/`bearer`/`session`, `?apiKey=` and `Cookie:` are covered, and a page warn is no longer written to `errors.jsonl` as well as `app.jsonl`.
- **Window and chrome state stop crossing:** context menus use a tag range disjoint from the app menu's, find-in-page keys its query per window and drops a stale completion, a repeated `sleepPrevent` no longer leaks its first assertion, a bare key is refused as a global hotkey, `dock.badgeLabel` proves the tile is reachable, and shortcut unregister keeps its bookkeeping until the OS agrees.
- **Native constants and handles are pinned**: the Windows style write uses `NOSIZE | NOMOVE | NOZORDER | NOACTIVATE | FRAMECHANGED` (`0x37`) instead of `0x34`, which had been moving every styled window to `0,0` and resizing it to 0×0; a failed surface create returns `-1` instead of `0`, which had aliased the app's own webview; all 19 WebView2 slot constants are pinned to published interface order, after `get_Uri`/`put_Cancel` were off by one and dereferenced address `0x1`; Linux captures carry a generation id so a late callback cannot answer the next capture; the `GtkFixed` host and the view-state and host tables release their slots.
- **Extensions are validated before they are embedded.** `crust build` fails on a module with no default export or a duplicate name, naming the file, instead of bundling it and dying in `registry.register` at startup while `crust dev` kept running. Generated bindings refuse a symbol that collides with a generated local, and a failed `reload()` leaves the working dylib usable.
- **The gate sees what it claims to see.** `bun run test` discovers every `*.test.ts` (it had skipped `probe.test.ts` and `guard.test.ts`, including the regression for the previous "killed app prints exit 0" false pass), `test:no-skips` fails on an unapproved skip, `check:lines` walks `src/cli/build/` instead of pruning any directory named `build`, `check:links` validates the nav every page renders, and `skill:check` runs in CI and the release gate.

### Docs

- The config reference documents `dev.ignore` and `singleInstance.id`; its prose about what `app.id` decides and how a `ConfigError` reports itself moved to `reference/config-rules` rather than being trimmed at the 200-line cap.
- The keychain guide states that an ad-hoc bundle has no `application-identifier` entitlement, so `keychain.set` is refused, and that `found: false` does not mean "nothing stored yet".
- Agent-memory pages that described three already-fixed security holes as live, and three wired surfaces as "not wired", were corrected.

## [0.2.11] - 2026-11-21

### Added

- **`window.capture` on Linux.** WebKitGTK's own `get_snapshot` renders the app's webview, so a Linux app's page can now be photographed the same way macOS and Windows can: `{ ok, width, height, scale, png }` with a base64 PNG, no focus and no Screen Recording grant, because the picture comes from the view rather than the screen. Proven in the real GTK smoke, `480x320 at scale 1, 2849 PNG bytes, signature 89504e470d0a1a0a`, which is also the first time an agent could see a Linux crust page at all.
- `browser.capture` still refuses on Linux by name: the app's own view and a placed browser surface render through different calls, and screenshotting the screen would return something other than the surface. The docs say that rather than implying parity.

### Retired

- `0.2.12` and `0.2.13` are not cut. Their content shipped inside `0.2.9` and `0.2.10`, the Windows and Linux browser surfaces, the Windows preview host, and the Linux statement that no embedded system preview API exists. Parallel lanes landed them under one version, and a tag with nothing new would claim a change that did not happen.

## [0.2.10] - 2026-11-21

### Added

- **The embedded browser surface on Windows and Linux.** `browser.open/navigate/state/setBounds/close` now work on all three platforms, from the same plugin and the same `browser.origins` allowlist. Windows hosts a WebView2 controller in a child window over the surface table merged earlier, so each surface keeps its own controller, bounds and navigation; Linux places a `WebKitWebView` in a `GtkFixed` host inside the window's overlay. Both install the same rules as darwin: no bridge token, `target=_blank` and `window.open` re-checked against the allowlist and handed to `opener`, and capture permission denied on the surface.
- **`browser.capture` stays macOS-only, and says so.** WebView2's `CapturePreview` needs an `IStream` and WebKitGTK's `get_snapshot` answers a cairo surface, so both answer `not-implemented` naming the call instead of screenshotting the screen. The surface itself is cross-platform; the picture is not, and the docs state that rather than implying parity.

### Fixed

- **The Linux surface ignored `setBounds`.** A `GtkBox` allocates every child the full cross-axis, so no request, alignment or expansion flag could make the surface 180x90, the diagnostic showed the surface's parent pointer was the box itself. It now lives in a `GtkFixed` host, and the ubuntu smoke pins the allocation: `220x120 then 180x90 for 180x90`, with `parent` differing from `box`.

## [0.2.9] - 2026-11-21

### Added

- **A real terminal, `pty`.** `open`/`write`/`resize`/`close`/`list` over a real pseudo-terminal, with `pty-data` (base64 frames) and `pty-exit` events. macOS and Linux use `Bun.Terminal`, so no FFI and no `openpty` binding; Windows opens a ConPTY through the shim's `CreatePseudoConsole` and runs `pty.shell` (`cmd.exe` by default) with `PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE`. The plugin registers only when `crust.config.ts` has a `pty` section, `pty:open` is its own capability never implied by `shell`, and every child goes through the child-reap path so a terminal cannot outlive `quit()` or the SIGTERM a `crust dev` restart sends. Proven both ways: `e2e:pty` types into a real shell locally, and `gate (windows)` runs the same through ConPTY (`pid 7540 opened at 100x30`, output in four base64 frames, resize answered, pid gone after `close`).
- **`preview`, the system preview panel.** `preview.show({ path, width?, height? })` and `preview.hide()`, with the path contained by the app's own `fs.scope`. macOS shows a `QLPreviewPanel` over the window, so a `.docx` renders without Office and without touching the page; Windows hosts an `IPreviewHandler` in a child window (`no-handler`, `not-a-file` and `preview-failed` are named results, not a blank window); Linux answers `not-implemented` with the reason, because no embedded system preview API exists there, and `opener` remains the way to open the file in its own app. `e2e:preview` proves show, hide and the out-of-scope refusal with a real `.docx`.
- **`browser`, an embedded web surface.** `open`/`navigate`/`state`/`setBounds`/`close`/`capture` over a second `WKWebView` inside a window, with its own `WKWebViewConfiguration` and **no bridge token**, so remote content cannot reach `window.crust`. Loading is limited to `http(s)` origins listed in `browser.origins`; `target=_blank` and `window.open` are handed to `opener`; capture is denied on the surface so a page cannot trip TCC for the app. `browser.capture` returns the surface's own pixels because `window.capture` cannot see a native sibling overlay. `e2e:browser` proves the title, a live `setBounds` with two captures, the foreign-origin refusal, the capture denial and the popup handoff. Windows and Linux adapters follow in the next release; their groundwork (a surface handle table, an overlay container) is already in.
- **`window.create { activate: false }` and `testing.activation`.** A passive create shows the window (`orderFrontRegardless` on macOS, `SW_SHOWNOACTIVATE` on Windows, plain show on Linux) without becoming key or bringing the app forward. `testing.activation` is `"auto"` (today's launch), `"none"` (never activate, and `accessibility.elementCount` answers a typed `needs-activation` instead of an empty tree) or `"on-demand"` (activate once for the first call that needs it). A probe can now drive and capture a page with the frontmost app unchanged, measured `ghostty → ghostty`.
- `e2e:preview` and `e2e:browser` are gate steps in CI, on the macOS runner, behind the same window-available check as every other windowed suite.

## [0.2.8] - 2026-11-21

### Fixed

- **A `shell` or `sidecar` child no longer outlives crust.** Only the page's own `kill` reaped a process; `app.quit()` and the SIGTERM that a `crust dev` restart sends both ended the app and left every spawned child running. `src/child-reap.ts` now tracks what the app spawns: `quit()` sends SIGTERM while the logger flushes and a synchronous exit pass sends SIGKILL, which cannot hang the quit. Proven with real children that trap TERM, through both `quit()` and SIGTERM.
- **The updater can follow GitHub Releases.** Every 3xx was refused, so `…/releases/latest/download/…`, a 302, could not serve a feed or an artefact. It now follows at most five `https`→`https` hops, re-checks each `location`, and refuses any `http:` target before the request. The boundary stays the pinned Ed25519 `updater.pubkey` over the bytes, not the hostname, so a redirect that changes host cannot widen what installs.
- **`media-src` was missing from the default policy**, so `blob:` audio and video were refused by fallback to `default-src`. It is `media-src 'self' blob:` now: a page that records can play back what it recorded.
- **A single-file app could not declare `security`**, so it had no CSP override, no grants and no microphone. One `crust-security:` JSON line, `//` in a module, `<!-- -->` in HTML, reaches the built config through the same validator as `crust.config.ts`.
- **`crust dev` serves no crust CSP while a built app does**, which made an external provider call work in dev and fail after build. It now says so on startup instead of leaving the difference to be discovered in production.

## [0.2.7] - 2026-11-20

### Fixed

- **A field named `keys` is no longer deleted.** The redactor matched any field name containing a secret-ish word, plurals included, so `{ keys: ["a", "b"] }` was written as `[redacted]` and the array was gone, one app renamed its field to `shape` to get it back. The names are curated now: `token`, `seed`, `secret`, `password`, `passphrase`, `credential`, `authorization`, `cookie`, `keychain` and the compounds `apiKey`/`privateKey` in both casings, plus their plurals. `key`, `keys`, `publicKey` and `keyCount` survive, because a bare `key` is as often a lookup table as a secret and over-redaction costs information nothing can recover. A token inside a URL query is still masked.
- **Log lines are no longer all red.** The mirror called `console.error` for every record, so `debug` and `info` landed on stderr and any terminal that tints stderr painted the whole stream red, and `crust dev 2>` captured everything. The mirror routes by level: `debug`/`info` to stdout, `warn` to `console.warn`, `error` to stderr.

### Changed

- **`crust dev` starts at `info`, not `debug`.** A line per invoke is useful when chasing one and noise the rest of the time: `bridge.invoke` on success is `debug`, a failed invoke is `warn` (`error` for `handler-error`/`not-implemented`), `bridge.refuse` and `platform.refuse` stay visible, and lifecycle (`app.*`, `window.*`) is `info`.
- **The level is yours to set**, first one wins: `crust dev --log-level <level>` for one run, `CRUST_LOG=<level>` for a shell, `logging.level` in `crust.config.ts` for the app, then `info`. `--log-level` is validated (`unknown log level "loud", expected trace, debug, info, warn or error`), it is refused on any command but `dev`, and a malformed `CRUST_LOG` says so once and keeps the config or default rather than silently falling back.

## [0.2.6] - 2026-11-20

### Added

- **The framework writes the story of a run, as JSONL.** `logs/app.jsonl` rotates at 5 MiB across three generations and `logs/errors.jsonl` keeps warn and above; every line carries `ts`, `level`, `source`, `event`, `msg`, `pid` and a monotonic `seq`. The sources carry the fields worth querying: `bridge.invoke` (window, ns, cmd, durMs, ok, code, bytes), `bridge.refuse` (the reason, because `forbidden` alone is a riddle), window lifecycle with frames, `page.error` with stack and url, `page.console`, and platform refusals with the API that refused.
- **App code logs through the same system**: `log.info("sync finished", { files: 12, ms: 340 })`, same sink, same fields with `source: "app"`, the config's level applies, and `crust dev` interleaves both streams into the terminal. A page keeps `logging.write` behind a grant.
- Secrets never reach the file: bearer and seed tokens, keychain and stronghold values, and any field named like a secret are redacted, including a token inside a URL query. `e2e:logs` plants a value, triggers a `forbidden`, and fails if that value appears in any of the four files.
- `app.command` throws when the handler is not a function. `for (const name of COMMANDS) app.command(name, handlers[name])` used to register an `undefined` whenever a table entry was missing, and the failure surfaced at call time in whichever panel invoked it.

### Changed

- `logging` writes JSONL instead of `ISO LEVEL message`, and its default rotation is 5 MiB with `app.jsonl` / `app.1.jsonl`. `logging.write` keeps its shape: `{ level, message }` → `{ written, reason, path, line, rotated }`.

## [0.2.5] - 2026-11-20

### Added

- **A crust app can ask for the microphone.** A WKWebView refuses `getUserMedia` without `NSMicrophoneUsageDescription` and, under hardened runtime, `com.apple.security.device.audio-input`; crust shipped neither, so no crust app could record and `tccd` kills an unbundled process that asks without a purpose string.
- `security.microphone: "<sentence>"` is the whole opt-in. The sentence is validated as a real one (two words, terminal punctuation) because macOS shows it verbatim in the permission prompt; it is copied into the plist key, and the audio entitlement is added to the hardened-runtime entitlements.
- No `WKWebViewConfiguration` switch is needed on macOS 13+: `WKUIDelegate` treats an unimplemented capture permission as `.prompt`, so a runtime UI delegate grants microphone-only requests when configured. Camera and microphone-plus-camera requests are denied, every request is denied when the key is absent, and `crust dev` always denies because an unbundled process cannot carry a purpose string, that is why capture must be tested in a built bundle.
- Proven end to end: the probe reached the OS prompt, the grant produced `getUserMedia granted, 1 audio track (MacBook Air Microphone)`, and the run exited 0.
- Windows and Linux deny capture today: WebView2's `PermissionRequested` and WebKitGTK's `permission-request` need their own handlers, and the config type says so rather than implying parity.

## [0.2.4] - 2026-11-20

### Added

- **A window keeps the size you gave it across a `crust dev` restart.** Editing the backend restarts the app, and the window used to come back at the configured size, `window-state` existed but nothing called `restore()`, so a saved frame only applied if a page asked. The frame now lives for the life of one `crust dev` process: the runner hands its child a state directory it owns and deletes on exit, so a restart reopens at the size it had and a fresh `crust dev` starts from the config. A built app has no runner and keeps the config size, which is a decision rather than an omission.
- The save is debounced on frame change, not deferred to shutdown, because a dev restart is a `SIGTERM` that `registerShutdownSignals` turns into `process.exit(0)`, `before-quit` never runs, so a quit-only save would lose exactly the size worth keeping.
- A restored frame is validated against every display's work area before it is applied: fully off-screen is rejected, partial overlap accepted, and no displays reject everything, so unplugging a monitor cannot restore a window nobody can see.
- `e2e:dev:size` proves both halves, a restart keeps `1024x700`, and a fresh `crust dev` opens `900x672` again.

## [0.2.3] - 2026-11-20

### Added

- **`crust init --solid` scaffolds a Vite app with Solid 2.** Solid 2.0 shipped stable on 16 November 2026 and changed two things that make the obvious template fail: `solid-js@2` no longer exports `./web` (the DOM renderer is `@solidjs/web`, so `import { render } from "solid-js/web"` fails with `"./web" is not exported under the conditions […]`), and `vite-plugin-solid@2.11.17` peers on `solid-js ^1.7.2`. The Solid 2 plugin is the renamed `@solidjs/vite-plugin@3.0.1` (peers `solid-js ^2`, `vite ^8 || ^9`), and the template needs `jsxImportSource: "@solidjs/web"`, without it the build fails in a way that reads like a plugin bug. It is not SolidStart: Solid 2 retired it, and `dev.url` wants one SPA on one origin.
- Measured from `crust init --solid`: 11 files, `bun install` 42 packages, `vite build` 52 modules, `crust build` 86.60 MiB, and the launched app printed `greet hello solid (page call answered)`.

### Fixed

- **`crust doctor` refused darwin-x64** as `macOS arm64 only`, while the release matrix builds `bun-darwin-x64`, the install page names it and `docs/limits` promises both architectures, the checker was refusing a platform crust ships. It accepts arm64 and x64 now.
- **Every scaffold shipped `actions: ["app:invoke"]`**, the broad alias that authorises every app command, present and future. All five templates grant the command they actually register (`app:greet`), with a comment saying a new command needs its own action. The skill's examples were changed to match, so the docs, the scaffold and the checker now agree.

## [0.2.2] - 2026-11-19

### Added

- **An agent can now see the page and drive it.** `window.capture { label }` answers `{ width, height, scale, png }`, a base64 PNG of the page as the webview rendered it, sized in page pixels at the window's scale factor. It is `-[WKWebView takeSnapshotWithConfiguration:completionHandler:]` on macOS, so it needs no Screen Recording grant and never captures the display; Linux and Windows answer `not-implemented` with `requires` naming the API each would need, rather than pretending. Measured on a 1100×760 pt window at scale 2: a 2200×1520 PNG of 80,941 bytes.
- **A `testing` namespace that drives the page the app owns**: `click`, `clickAt`, `type`, `key`, `hover`, `query`, `waitFor`, `console`. Every command runs `evaluateJavaScript` in that window's webview and dispatches DOM events, so nothing moves the cursor, posts a `CGEvent` or asks for Accessibility, and the events are what your handlers already listen for. `type` sets the value through the prototype's setter and then dispatches `input`, because a plain assignment leaves React and Vue state holding their own copy, which is the difference between a test that passes and a test that lies. `console` needed a hook in the page's own world, composed into the existing bridge source so the token model is untouched.
- The namespace is registered only when the process starts with `CRUST_TEST=1`; without it the invoke is `unknown-plugin`. A config key was rejected for this because it would ship in the app's own config and could be left on.
- `SKILL.md` and the docs site gained the surfaces: **Test an app** in the skill, `api-testing` as a reference page and in the sidebar, and a `capture` section on `api-window`.

### Changed

- The docs reference is now checked for coverage: every registered namespace must have a reference section or a guide, and the test names the ones that do not. `screen` gained the section it was missing.

## [0.2.1] - 2026-11-19

### Fixed

- **A macOS window could not enter real fullscreen.** The green button showed the zoom `+`, maximise to the visible frame, instead of the two fullscreen arrows, in `crust dev` and in a built `.app` alike, because `window-create.ts` set collection behaviour `257`, which is `canJoinAllSpaces | fullScreenAuxiliary`. `FullScreenAuxiliary` (256) marks a window as another app's helper that may appear *inside* someone else's fullscreen Space, and that bit disqualifies it as fullscreen-primary, so AppKit swapped the button. The window is now `moveToActiveSpace | fullScreenPrimary` (`130`): `FullScreenPrimary` (128) is the bit that makes the green button fullscreen, and `MoveToActiveSpace` (2) keeps the launch behaviour the old `CanJoinAllSpaces` was there for, an activated window moves to the Space the user is looking at, so a launch inside a fullscreen Space is not stranded on the desktop Space. `CanJoinAllSpaces` could not stay: a window present on every Space has no single Space to transition into. The create path now reads the behaviour and the fullscreen style bit back from the live window and prints them, so the number is measured rather than assumed.

## [0.2.0] - 2026-11-19

### Changed

- **`crust build` owns the release stages; `sign`, `dmg` and `notarize` are gone as commands.** They were four verbs over one pipeline with the order documented rather than enforced, `crust dmg` failed with "run crust build first", `crust notarize` was meaningless without `crust sign`, and `crust package` would wrap a `.app` from an earlier build. The stages are flags now, run in the order a release actually needs:

  ```
  crust build                       build + ad-hoc sign
  crust build --sign                Developer ID sign
  crust build --notarize            sign → zip → submit → staple → validate → spctl
  crust build --dmg                 disk image, built from the stapled app
  crust package --format nsis,appimage
  ```

  Each refusal names what is missing rather than saying "invalid": `--notarize` without `--sign` says an ad-hoc signature cannot be submitted; `--sign` with no identity names `CRUST_SIGNING_IDENTITY` and its format; `--dmg` on Linux says a disk image is macOS only. The image itself is not notarized, the app inside it is stapled, which is what a user gets.

  **Breaking:** three public commands disappear. The CLI contract rows were rewritten rather than deleted, so every behaviour they pinned still has a test, and `e2e:package` drives the new flags with its assertions intact.

## [0.1.33] - 2026-11-19

A hunt across the whole framework, twenty-three lanes, one field each, and the fixes that survived
validation. Two of these shipped in `0.1.32` and are the reason this release exists.

### Fixed

- **A Windows or Linux app with `fs.scope` crashed on start.** `createFsPlugin` was read through a closure that ran before the `await import` that defines it, so `nativePlugins(…, "win32")` threw `ReferenceError: Cannot access 'createFsPlugin' before initialization` before any window opened.
- **`fs` could be escaped with a symlink.** `canonical()` folded `..` lexically and the command then ran the raw path, which the OS resolves through the link, `…/scope/link/../secret.txt` passed the scope check and read a file outside the grant. The check resolves the real path now, so what it compares is what the operation touches.
- **A page could give its new window another window's grants.** `window.create` kept a page-supplied `?window=` on a bridge-owned URL, and the document token is bound to the label in that query. The label is forced from the command, only a seed token may mint, `crust dev` injects a minted non-seeding token instead of the process token, and issued tokens are capped at 256 with FIFO revocation.
- **Windows: closing one window quit the app, and eight closes wedged it.** `WM_DESTROY` posted a quit unconditionally and never released the WebView2 controller slot, so a three-window app ended on the first close and the eight-slot table filled permanently. The slot is released and the quit is left to the runtime's own `window-all-closed` watcher.
- **`before-quit` never fired on the common quit.** Closing the last window went straight to `platform.quit()` → `process.exit(0)`, so the save-on-quit listener the lifecycle guide shows never ran. The order is `window-all-closed` → `before-quit` → `will-quit` → quit, and a throwing listener is named rather than blocking termination.
- **`store` and `window-state` lost writes under concurrency.** Both did an unserialised read-modify-write, so `Promise.all([set a, set b])` left one key, reproduced. Mutations are serialised per file and re-read inside the lock.
- **Every crust app wrote the same `window-state.json`.** The plugin was built with no app id or root and fell back to a shared directory. It now receives both, at all three call sites.
- **`keychain.get`/`list` returned truncated data as success.** After a second overrun they clamped to the buffer and answered `{ ok: true, found: true }` with a prefix of the secret. They re-read up to three times and then throw a named error.
- **`crash-reporter`'s data-root fence was lexical**, so a symlink inside the root wrote records outside it. The fence compares real paths.
- **`dev.url` accepted `localhost:5173`**, which parses as scheme `localhost:` with an empty host, startup passed and the failure arrived 30 s later as a connection error. It must be an absolute `http(s)` URL with a host.
- **A custom CSP could never admit the bridge's nonce**, so a strict `script-src` blocked the inline bootstrap and every invoke failed silently. Such a policy is refused at config time with the reason, including when the restriction arrives through `default-src`.
- **The `--next` scaffold never quit**, the only one of the five templates without a `window-all-closed` listener.
- **`probe()` reported `exit 0` for an app it had just killed**, because the deadline SIGTERM produced a clean exit code. It is `null` on timeout now.
- **The dev page could lose `window.__CRUST__`.** Minting the page token inside `transformIndexHtml` made the client depend on a race with the bridge binding. The runtime mints once when the bridge binds, and `crust/vite` injects from the environment again with no round trip.

### Added

- **A probe that can take the screen now fails the suite unless it restores focus.** The check decides from what a file does, spawns a built `.app`, spawns under `dist/`, calls `createNativeWindow`, runs `open -a`, or runs `crust dev`/`build` and launches the result, across `scripts/`, the repo root, `examples/`, `research/` and `spike/`, and fails naming the file and the fix.

### Changed

- **`window.setSize`/`getSize` speak the frame**, and the docs state the namespace counts precisely: 32 plugin namespaces, 34 with `app` and `single-instance`, 35 when an `updater` is configured.

## [0.1.32] - 2026-11-18

### Fixed

- **A stopped app left its bridge token behind.** `startApp` recorded the token in a process-wide slot and `stop()` never cleared it, so a later `window.create` in the same process resolved a relative URL against a document that still carried the previous app's `&token=…`, a credential outliving the app that owned it. The handle now clears what it recorded on `stop()`, so the writer is the only code that has to remember and a stale token cannot survive a stop in production either. Found by a test that passed alone and failed when another file shared the process, and the first guess (the platform singleton) was wrong: the leak was the token, with the singleton a second, latent one.
- **The `tray-tick` suite left a platform registered.** `createPlatform` registers its instance process-wide and that suite builds one per test, so leaving it set made a later file's `window` namespace answer over the fake platform instead of its own. Test-only, but the same class as the leak above.

## [0.1.31] - 2026-11-18

### Fixed

- **Windows and Linux can be resized, and a page follows its window.** On macOS the window always resized; the **webview** did not, so the page stayed at the size the window opened at and the app looked frozen (`window 1600x840, content and webview 1100x760`). Two Auto Layout mistakes hid each other: a fixed width/height pair pinned the webview, and the content view had its autoresizing turned off with no constraints of its own, so removing only the pair collapsed the content view to `0x0`, which is why neither half was obvious alone. The webview is now four edge pins with no size of its own. `e2e:window` asserts the page's own viewport in **both** directions (`900x640 → 1200x760 → 640x460`), because a one-way constraint passes growing alone; against the old code both assertions fail with `page saw 900x640`.
- **A Linux window with `minWidth` could never be made shorter.** The shim took only `minWidth` and passed the *opening height* as the second size request, so `gtk_widget_set_size_request` floored both axes: a 900x600 window with `minWidth: 400` could not be dragged below 600 px tall. `minHeight` never reached the shim at all. Both minimums now arrive, and an absent one sends GTK's `-1` ("no request") rather than `0`, which is a real floor of zero.
- **`autostart.enable` claimed success on Windows and Linux while writing a macOS plist.** The plugin computed `~/Library/LaunchAgents/<id>.plist` with no platform check, so both OSes got `{ ok: true, enabled: true }` for a file nothing there reads, the one finding in the platform matrix that *looked* like success, and the worst kind, because the app believed it would start at login. Each OS now has its own mechanism: the LaunchAgent on macOS, an XDG entry at `$XDG_CONFIG_HOME/autostart/<id>.desktop` on Linux, and a named `unsupported-platform` refusal on Windows, whose mechanism is a `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` value this build does not write. `isEnabled` and `disable` read the mechanism back instead of repeating what `enable` asked for, on Linux `Hidden=true` and `X-GNOME-Autostart-enabled=false` count as off, and an id holding a path separator is `bad-request`, since it names a file. The typed answer's `plistPath` is now `path`, which is what it always was.

### Added

- **Windows and Linux get their own `window` adapters.** Every window-shaped plugin was wired to the darwin adapter on every OS, so off macOS the namespaces existed and answered `not-implemented` with `requires: "NSWindow"`, a capability list reads that as supported, which is how a resize proof ended up hand-driving `SetWindowPos` to get around it. Windows now has `create`, `close`, `focus`, `setTitle`, `list`, `isOpen` and the full state set (`setSize`/`getSize`, position, minimise/maximise) on the window rect; Linux has those plus `alwaysOnTop`, `fullscreen`, `decorations` and `opacity` on GDK. Both refuse by name what they cannot honestly do, GTK3 has only a per-window cursor, Wayland gives no placement, and Win32 style read-backs the first pass could not make.
- **The Windows arm64 runtime proof asserts the page followed the window.** It patches the scaffold so the page reports its own viewport and the backend resizes the real HWND `900x640 → 1400x900 → 700x480`, checking each answer against the client rect it measured, ±2 px after dpr. Both directions are required; a settle timer fails with the numbers rather than a bare timeout.
- **`notification` and `tray` work on Windows and Linux.** Windows uses a tray balloon (`Shell_NotifyIconW` + `NIF_INFO`), a real toast needs an AppUserModelID and a COM activation server, which `bun:ffi` cannot reach, and `NIM_ADD`/`NIM_MODIFY`/`NIM_DELETE` on a hidden window dispatched by the existing pump, with `CreatePopupMenu` + `TrackPopupMenu` for menus. Linux uses libnotify over `dlopen` and `GtkStatusIcon` + `GtkMenu`. `tray.setTitle` refuses by name on both, because neither surface has a text label; `requestPermission` answers `granted` with `NO_PERMISSION_MODEL`, because there is nothing on either OS to ask.

### Changed

- **`window.setSize` and `getSize` speak the frame**, and the design docs now say why the webview has no size of its own, that reasoning is the kind that gets "simplified" back.

## [0.1.30] - 2026-11-18

### Changed

- **The CLI is `cac`.** The 141-line hand-written argv parser, the hand-written help string and the dispatch switch are gone: one `cac("crust")` instance registers the ten options, the eight commands with their actions, and the help examples, and `cli.parse(argv, { run: false })` does the parsing. `crust --help` and `crust <command> --help` are now rendered by cac from that registration.

  Four behaviours stay manual because cac's defaults fight them, each measured against cac 7.1.0 rather than its README: `--version` prints the bare version (cac appends platform and Bun version), no arguments and `crust nope --help` exit **1** (cac's help exits 0), and the error wording is unchanged (`unknown option --wat`, `--dir needs a value`). `src/cli/cli-contract.test.ts` pins all of it, 28 rows, one real-entry spawn each.

### Added

- **`SKILL.md` at <https://crust.jyz.land/SKILL.md>.** The docs are 58 pages and ~5000 lines, which is correct and far too much to load before writing a first app. This is the working surface in one file: scaffold, config, the page-side API, the capability model, the 32 namespaces with their commands, the CLI, the failure codes, and the gotchas that cost time.

  Its command table is **generated** from the live plugin registry, `scripts/skill/registry.ts` enumerates every namespace and command, and `bun run skill:check` exits 1 with a diff when the committed file is stale. Written after a blind test: a lane given only that URL had to guess every plugin command and guessed wrong about `store`.

### Fixed

- **`crust init` from a release tag wrote an unpinned dependency.** The scaffold depended on `github:JeffreyJYZ/crust` with no version, so `bun install` resolved whatever `main` was at that moment, two people scaffolding a week apart got different code, and neither got the version they asked for. The specifier now names the running version (`#v0.1.30`); a development build has no such tag and stays unpinned, and a checkout keeps `link:<root>`.

## [0.1.29] - 2026-11-18

### Added

- **`Platform.destroy(label)`, on all three platforms.** The seam had `createWindow`, `window` and `quit` but no way to close one window, so closing only worked on Linux, through a method on the concrete class, and every `quit()` had its own path. `destroy` is now required, all three implement it, and each platform's `quit` drives it, so quitting closes windows the same way a caller would.

### Changed

- **`crust dev` watches `native/`.** The watch covered the backend entry and the generated extension modules, but not the source those modules are compiled from, so editing `native/clock.c` restarted nothing and a rebuilt extension never reached the runtime. The filter takes `.c`, `.rs` and `.zig` as well as `.ts`, and stays non-recursive: compilers write into `target/` and `zig-out/` children, and a recursive watch would restart on every object file.
- **`i18n.load` no longer blocks the pump.** It is a page-facing command that read its directory synchronously, `readdirSync` plus one `readFileSync` per locale file, on the same thread as the pump. It is async now. Measured: a 50-file catalogue goes 17.3 ms → 16.8 ms, which is inside one repaint tick either way, so there is no stall to see today; 3000 files under three concurrent loads goes 43–80 ms → 17.0 ms. The fix removes the class of stall, not an existing one. `JSON.parse` stays synchronous deliberately, it is microseconds at these sizes.

### Fixed

- **NSIS installers shipped no sidecars.** `nsisOptions()` passed no `sidecars`, so `buildNsis` fell back to manifest discovery from a directory that had none and the installer carried only the binary. `build.sidecars` is passed through now, and the installer emits `File /oname=bin\tool.sh "…"` plus `crust-sidecars.json`, the same shape AppImage already used.

### Documentation

- **The install page pinned `#v0.1.26`**, two releases behind, and the release whose Windows `init` writes an unparseable `package.json`. Both pins now say `v0.1.28`, each re-measured first: `bunx …#v0.1.28 --version` answers 0.1.28, a real `init` writes a parseable manifest, and the tap's remote formula names the `v0.1.28` tarball. The local tap clone still said 0.1.26 because it had not been fetched; the remote is what `brew install` reads.
- **`crust build` assembles an `.app` only on macOS.** Six pages and the README described the bundle and its ad-hoc signature as the build's output on every platform. Off darwin it is the flat binary, and the updater artifact is therefore macOS-only. Corrected in `reference/cli`, `guides/package`, `guides/release`, `limits`, `start/install` and the README.
- **`app.on("error")` is documented.** The lifecycle fix made it reachable, a platform with no lifecycle concept now answers there once instead of staying silent, and no page listed it.
- **`power`'s refusal names the right API per platform**: `IOPSCopyPowerSourcesInfo`, `RegisterPowerSettingNotification` (User32, Powrprof exports the differently-named `PowerSettingRegisterNotification`), and UPower over D-Bus. The claim was never false, only incomplete, and an incomplete `requires` sends someone looking for the wrong library.

## [0.1.28] - 2026-11-18

### Fixed

- **`crust init` on Windows wrote a `package.json` that could not be parsed.** The checkout path was substituted straight into the template's manifest, so the dependency read `link:C:\a\crust\crust`, and `\a` and `\c` are not valid JSON escapes, so `bun install` failed with "failed to parse package.json" before reading anything else. Every Windows checkout produced a scaffold that could not install. The path is normalised to forward slashes, which Bun resolves on Windows.
- **`crust build` assembled a macOS `.app` on Windows and Linux.** `assembleApp` ran unconditionally, so a Windows build produced the flat binary *and* a bundle around a second copy of it, 96.78 MiB twice, then told the user to `open …X.app`. The bundle is the shipping unit on macOS and nowhere else; `bundlesApp(platform)` now decides, `BuildResult.assembled` is optional, and every consumer handles the flat case.
- **`crust init` was never exercised on Windows before.** Both defects above were found by dispatching a runtime proof on `windows-11-arm`, scaffolding, installing, building, running, and asserting that a window opened and an invoke round-tripped. That proof now passes on arm64 silicon.
- **A platform with no lifecycle answered with silence.** `watchLifecycle` swallowed the typed refusal on every tick, so `app.on("before-quit", …)` registered a listener that was never called and never told why. The refusal surfaces once on the `error` channel with its `code` and `requires`, the poll stops, and no subscriber means a warning rather than nothing.
- **The crash-guard test wrapped a 5000 ms wait in a 5000 ms test timeout**, so a slower CI runner could never reach the inner deadline. The wait gets 15 s and the three spawn-and-compile tests declare 30 s.
- **The generated native-extension module did not type-check.** The spec was passed to `dlopen` as an untyped literal, so `ffi.symbols` degraded to `Record<string, Function | undefined>` and every export was "possibly undefined" returning `unknown`, 18 errors in a scaffold. `const SPEC = { … } as const` lets `dlopen` infer a precise `Library<typeof SPEC>`.
- **Three failures named nothing a person could act on.** A bridge that cannot bind now says which port range it tried and how to find the holder; a build with no entry names the path and the two places it can live; a plugin handler that throws names the plugin, the command, and that the fault is the handler's rather than the bridge's.
- **Windows `keychain.list` was documented as not-implemented** on three pages while the shim had bound `CredEnumerateW` and the adapter enumerated accounts. Only Linux has no enumerator.

## [0.1.27] - 2026-11-18

### Added

- **A Windows arm64 release.** `bun build --compile --target=bun-windows-arm64` is a real target on Bun 1.4.4, it emits a PE32+ Aarch64 image, so the release table gains a sixth entry and the matrix builds it on a native `windows-11-arm` runner rather than an x64 one that could only skip its own proof. `verify-assets` grew the same row, so a release missing that asset fails instead of quietly shipping five. Windows arm64 also needed work below the table: `RECT` is passed by value under AAPCS64, and all 69 `bun:ffi` declarations were checked against their C prototypes.
- **A Linux keychain.** libsecret's `secret_password_*v_sync` creates its own `GMainContext` and `GMainLoop`, so a headless caller can use it and crust needs only `libsecret-1.so.0` plus a Secret Service provider on the session bus. The sixth Linux shim part binds that API and copies secrets into a static buffer, so no GLib allocation crosses `bun:ffi`. A machine without a provider still refuses, naming the package to install.
- **A gate that can see a skip.** `bun test` prints `1 pass, 1 skip, 0 fail` and exits 0, so a skip was indistinguishable from a pass. `test:no-skips` writes a JUnit report and fails on any `<skipped/>` outside an explicit allowlist.

### Changed

- **The test path list was a substring filter.** It named `src/bridge`, `src/plugins` and so on; `bun test src` also matched an untracked vendored mirror and reported failures that were not this repo's. The script now names `./src` and `./examples`. The reported 41 failures and 202 previously-uncollected tests were measured against that untracked mirror and cannot be re-measured from a clone.
- **AOT is detected by trying the flag.** The branch probed `bun compile --help`, a subcommand stable Bun does not have, so it always answered no. It now tries `bun build --compile --aot`; stable 1.4.4 gains no bytes from it, so it is kept because it is free rather than because it helps. `bun-version` is pinned in the workflow so a released binary stops tracking the runner's default.
- **A probe hands focus back to whichever app was frontmost before it started**, not a fixed terminal. Thirteen harnesses capture first and restore after, and both spawns are timeboxed so a wedged System Events cannot hold a gate.

### Fixed

- **Capability grants were spoofable.** The gate read the window label out of the request body while one process token served every window, so any page holding it could claim `window: "admin"` and receive that label's grants. The bridge now binds a label to the token when it serves a document and authorises on that; the body field is routing only. `app.invoke` also gates per command (`app:<name>`), with the flat `app:invoke` kept as a broad alias.
- **`updater.check` fetched any URL a page handed it**, while `download` applied the scheme policy. Both share one check now, and `install`/`relaunch` refuse `unsupported-platform` off macOS instead of half-working.
- **`build.sidecars` never reached the build.** The config was validated and documented and never passed to `buildApp`, so every built app wrote an empty manifest and every `sidecar.spawn` name was refused. Single-file builds and both installers carry it too.
- **`crust dev` on the Svelte and Vue scaffolds died `document is not defined`** with no window: the entry resolver picked the page's `src/main.ts`, which is the frontend. It now reads the HTML module entry, skips it, and picks the root `main.ts` (an explicit `--entry` still wins).
- **The native units leaked.** A serve never released its `NSData`, `NSHTTPURLResponse` or the strings it built; a download completion was attributed by queue position, so an out-of-order callback resumed the wrong task; and a failed class registration stayed cached, wedging the unit. The serve path has one `done:` cleanup label; the refused-task and download paths release through their own helpers. An ownership harness counts the releases, 0 on the old shim, 9 per serve on this one.
- **A chunked invoke body walked past `MAX_BODY_BYTES`**, which only checked `content-length`. Both body shapes are counted as they stream.
- **Window and tray failures answered inside HTTP 200**, so a caller reading only the transport could not tell a refusal from a success. The code now maps to the same status table `CrustError` uses, while the body and the client's resolution are unchanged, so a caller that ignores the result keeps working.
- **The shell env blocklist compared raw keys**, so `dyld_` walked past a check that refused `DYLD_`. **Plurals collapsed** `zero`/`two`/`few`/`many` into `other` (Arabic showed one form), `i18n.locale` disagreed with `translate` about which language was configured, and nothing bound `dir`. All six `Intl` categories are honoured and RTL is bound from the locale.
- **Documentation pages were wrong**, each found by reading the code: `permissions` still described the pre-fix spoofable model, `lifecycle` said four events where `AppEvent` has six, `screen` claimed a coordinate equivalence that does not hold, `reference/api` said `POWER_COMMANDS` was 4 where it is 10 and omitted six push commands plus `navigation.loadUrl`, `tray.setTooltip` and the binary `fs` commands, `reference/cli` had neither `--svelte` nor `--vue`, `reference/errors` omitted a 403 and the bad-token case, `start/first-app` and `start/files` omitted Svelte and Vue, `clipboard` documented `readImage` as refused when it is implemented, and `crash-reports` misspelled `SEGV_ACCERR`.
- **Every `same` row on the parity page now names its proof.** Two, `shortcut.*` and `autostart.*`, named nothing that ran, so the sweep gained cases; `autostart.enable` is skipped rather than driven, because it would write a real login item.

## [0.1.26] - 2026-11-18

### Added

- **Every Butter capability, closed and driven.** Typed IPC over a shared `InvokeMap`, `build.sidecars`, window material (vibrancy/mica/acrylic/tabbed), Svelte and Vue scaffolds, plain-HTML hot reload, lifecycle events with `app.info()`, screen listing, all six power events, devtools behind a dev-only flag, a page-facing SQLite surface, the OS keychain, `i18n.load(directory)`, and `app.icon` applied to the dock. Two premises in the parity briefs were wrong and are stated rather than papered over: dock badges are text-only in Butter too, and tray rows already replaced in place.
- `accessibility.announce`/`title`/`focus` post `NSAccessibility` announcements and move assistive focus, platform accessibility was a namesake before, able to read whether the tree was exposed but unable to speak through it. Linux and Windows refuse `announce` by name rather than pretending `NotifyWinEvent` is speech.
- `network.status`/`onChange` answer connectivity through `SCNetworkReachability`, beside the URL-scheme interceptor that answers a different question.
- `crash-reporter.report`/`configure`: a caught error in the page now writes a record through the guard's own store, tagged `webview`. Butter's `crash:configure` also takes an upload URL and crust deliberately does not, a crash reporter that uploads is the app's privacy decision.
- `sidecar.write`/`list`/`kill` with a real stdin pipe and a SIGTERM-then-SIGKILL grace; `fs.readBinary`/`writeBinary`/`mkdir` through the same scope check; `tray.setTooltip`; `store` named stores; `logging.configure({ file?, level? })`.
- **A CSP nonce.** The bridge mints 16 random bytes per document and stamps its own bootstrap and any authored inline `<script>` with it, so `script-src` is `'self'` plus that nonce and an injected tag is refused. `style-src` keeps `'unsafe-inline'`: inline styles are not the script-injection door.
- **A capability grant in every scaffold.** Each template's `crust.config.ts` grants its own `app:invoke`, and the test derives that from the page's own `invoke(…)` calls, so a template cannot drift from what it ships.
- **A content world for the token.** The credential and the invoke implementation live in a `WKContentWorld` the page cannot read or replace; the page gets one function, `window.crustInvoke`. Linux, Windows and Vite keep the fetch path.

### Changed

- Live parity evidence replaces the table as the proof: 101 of 110 mapped commands are driven against the real darwin platform, and the nine that remain each carry a written reason a headless runner cannot act on them.
- The parity page states the two settled differences outright, the loopback transport and the isolation pattern, with the reasoning that decided them.

### Fixed

- **`shim_keychain_get` never worked.** It built the class/service/account query and then a second dictionary holding only `kSecReturnData` and `kSecMatchLimit`, and searched with the second, a query naming no class says nothing about what to look for, so every read answered `-3` and a secret written by `set` could never be read back. The plugin suite passed because its fake adapter never ran the C.
- **`shim_keychain_list` killed the process.** Without `kSecReturnAttributes` the result is an array of item refs, and `CFDictionaryGetValue` on a non-dictionary is not an error code but a C++ exception. `CFArrayGetCount` was also declared `void*`, truncating a `long` on any caller that reads it.
- **`platform.quit()` left the process alive with every window gone for 40 s.** `applicationShouldTerminate:` defers with `NSTerminateLater` for a `before-quit` watcher, right for a user's Cmd-Q, wrong for a deliberate quit, so `quit()` now marks the termination deliberate and AppKit answers `NSTerminateNow`.
- **The sidecar manifest sat in `Contents/MacOS`**, where it is nested code to `codesign`, so every packaged build failed the ad-hoc sign with "code object is not signed at all". It now lands in `Contents/Resources`; Linux and Windows keep the flat path.
- **`tray.setTooltip` and `navigation.loadUrl` answered not-implemented on macOS**, both rows said `same` once the plugin half existed while the native setter did not.
- **The page could not hear `app:activate` or `app:before-quit`**, nothing emitted them through the bridge; the lifecycle drain now publishes `app:*` to every armed sink from the same loop that awaits the backend listeners.
- **The dev-react probe sent no window label**, so with templates declaring capabilities the bridge refused it as `app:invoke is not granted to a request with no window label`. That refusal was the gate working, a real dev page loads `?window=main`, so the probe now sends the field and the gate stayed as strict as it was.
- Four defects the e2e runs caught and the unit suite could not: the bootstrap was passed a whole `<script>` element to a function that already wraps its snippet, so the document shipped `<script><script>` and the page threw before `window.crust` existed (0 of 61 answers); `webviewConfiguration()` is one shared object whose controller WebKit copies into each webview, so the content-world bridge installed twice and the second copy scrubbed the token the first needed (a 401 race); and single-file mode's dev poller called `location.reload()`, which now loses `?token=`, so it re-imports the rebuilt module cache-busted instead.

## [0.1.25] - 2026-11-17

### Added

- **A permission model.** `security.capabilities` names a set of actions (`fs:*`, `dialog:openPanel`, `shell:spawn`), `security.grants` gives those capabilities to window labels, and the bridge checks before a handler runs, so a plugin cannot forget the gate and a third-party extension inherits it. Absent config allows every command, which is the one compatibility guarantee; present config denies by default, and a window label with no grant holds nothing. A refusal is a new `forbidden` (403) naming the action, the window, and the capability that would have allowed it. This is authorisation, not a sandbox: a label holding `fs:*` may reach every path the `fs` plugin can.
- New guide at `/docs/guides/permissions`, and the parity page gains six framework-guarantee rows.

### Changed

- **The bridge token is no longer served in the document.** It used to sit in the inline bootstrap of a token-free route, so any local process could `GET /` and read the credential the token exists to protect. It now rides the navigation URL the platform hands to the webview, the page reads it from `location.search` the way it already read its window label, and the document route answers `401` without it. The served HTML contains no token at all, which `server-document.test.ts` asserts directly.
- A page-created window naming an absolute URL on the app's own bridge now receives the token too, a page that builds one from `location.origin` names a path, not a different app, and the document route refuses it without the credential. A foreign origin is untouched, so the token never leaves the app's own origin.

### Fixed

- `minWidth`/`minHeight` constrain the window on every platform: `minHeight` was not a config key at all, and Windows ignored both because `WM_GETMINMAXINFO` was unhandled. The drag floor is the configured minimum, not the create size.

## [0.1.24] - 2026-11-17

### Fixed

- **Asset route traversal on Windows**, the guard split on `/` only, so a `%5c` segment decoded after the URL parser ran and `join(root, "..\\secret")` read outside the frontend root with no token. Both separators are now refused, and the resolved path is bounded against the root.
- **Script injection through a window label**, the injected bootstrap passed the label through `JSON.stringify`, which leaves `</script>` intact, so `?window=</script><script>…` ran in the bridge origin. `<`, `>`, U+2028 and U+2029 are escaped before the script body.
- **`crust.ready` never settled after a failed first invoke**, the handshake resolved only on success, so a wrong token, an unknown command or a non-JSON reply left `await crust.ready` pending forever.
- **Reserved JSON keys corrupted results**, a handler returning `__crustBytes` as data was turned into a `Uint8Array`, and a `__proto__` field changed the object's prototype instead of surviving as a field.
- **Every SSE disconnect leaked a cleanup**, `detached()` never removed itself, retaining a controller and subscriber per reload for the process lifetime.
- **The Windows frame scanner skipped the arrays it exists to catch**, pointer elements, 2-D bounds, initialisers and multiple declarators all returned no offence, each of them the 4096-byte `__chkstk` frame that crashes at 0xFFFF…F.
- **A failed window create burned a WebView2 slot permanently**, the error path never called `shim_webview_close`, so eight retries bricked window creation for the process.
- **The Windows and Linux pumps counted JS timer ticks as native iterations**, so a smoke that never pumped printed PASS.
- **A closed window resurrected as open after Cmd+H**, `appHidden` was ORed into liveness, and `-windowNumber` never clears after `-close`.
- **Four NSWindow action selectors were sent without their sender argument.**
- **A dangling symlink escaped both path scopes**, `realpath` failed on the missing target, the fallback re-appended the link's own name, and `Bun.write` followed it outside the sandbox.
- **A refused native call was reported as success**, `sleepAllow`, `shortcut.unregister`, `crash-reporter.uninstall`, `theme.set`, `power.state` and `accessibility.prompt` each had a working failure channel and ignored it.
- **Log levels were inverted**, `trace` was the lowest severity, so at `info` the chattiest line was written and `debug` was dropped.
- **A value flag consumed a following `--help` as its value**, `crust init --dir --help` created a directory named `--help`; help and version now short-circuit before validation.
- **`crust doctor` false-failed `.html`/`.ts`/`.js` single-file apps.**
- **Single-file React mounting accepted React 17** and then called the React 18 API.
- **A throwing `window-all-closed` listener left the app running with every window gone.**
- **Crash handlers never armed at launch**, so an app that did not call `crash-reporter.install` recorded nothing.
- **`store.json` ignored `app.id`**, every crust app shared one file.
- **`spctl -t install` assessed an `.app`** and reported a stapled, notarized bundle as failed.
- **NSIS shipped all of `dist`**, the macOS `.app`, stray AppImages and earlier installers went into a Windows install.
- **A failed release build left a public, partial release**, now a draft until every leg builds and `verify` passes.
- **The updater hashed only basenames**, so two different bundles could share one tree digest; the zip reader trusted attacker-controlled lengths; `download` followed redirects and never bounded the body.
- **Native extensions hardcoded macOS**, `.dylib` naming and `clang -dynamiclib` on all three platforms, `findTool` blind to `.exe`, and no ABI check before binding a dylib.
- **`shell.cwdRoot` accepted a relative path** and `app.id` accepted separators, each resolved against a different base by different consumers.

### Added

- `bun run test` covers the release tooling and the docs-reference truth tests, which were unreachable from the gate before.

## [0.1.23] - 2026-11-17

### Added

- `theme` plugin, `current`/`set`/`reset` plus a `theme:changed` event for light, dark or system, read back from the app rather than remembered.
- `dock` plugin, `badge`, `badgeLabel`, `bounce` and `progress` (a determinate bar, not a spinner).
- `power` plugin, `state` (battery, AC, low-power flag), `idleSeconds`, and `sleepPrevent`/`sleepAllow` with the assertion released on exit.
- `accessibility` plugin, `trusted` (the AX trust read), `prompt` (the one system prompt) and `elementCount` over the app's own tree.
- `navigation` plugin, `start`/`stop`/`state`/`reload`/`goBack`/`goForward` and four `navigation:*` delegate events, which need `start` before they fire.
- `findinpage` plugin, `search`/`next`/`previous` over `WKWebView` find.
- `downloads` plugin, `list`/`start`/`cancel`/`directory`/`setDirectory` over `WKDownloadDelegate`, four `download:*` events, and a destination confined to the app's data root.
- `network` plugin, `rules`/`setRules`/`log`/`clearLog` over a `WKURLSchemeHandler` with a 100-entry log, first rule wins, no match allows, one metacharacter (`*`) so no regular expression reaches the main thread.
- `crash-reporter` plugin, `last`/`list`/`clear`/`install`/`uninstall`, with records written by a second guard process from a fixed 84-byte little-endian layout.
- `i18n` plugin, `locale`/`setLocale`/`messages`/`translate` with `{name}` interpolation and `_one`/`_other` plurals.
- `store` plugin, `get`/`set`/`delete`/`keys`/`clear`/`save` over one atomic `0600` JSON file, with a corrupt file quarantined instead of overwritten.
- `stronghold` plugin, `open`/`set`/`get`/`delete`/`keys`/`close`, PBKDF2-SHA256 at 600 000 iterations plus AES-256-GCM, and no plaintext in the file.
- `fs.scope`, `list`/`allow`/`revoke` with grants persisted in `scope.json`, so a page can be granted a folder for longer than one launch.
- `window` chrome commands, `setOpacity` and `setDecorations` alongside size, position, always-on-top, fullscreen, minimize, maximize and cursor.
- `window.label`, answers which window the calling request came from, carried as `?window=<label>` on the window's URL and handed to the handler as `ctx.window`, so two pages on one bridge each read their own label and a page with no identity is refused by name.
- `app.activate` config, `always` (the default), `first` or `never`, deciding whether a window create brings the app forward, which is what puts a window on the active Space and therefore into AppKit's accessibility tree.
- `menu` plugin, `setAppMenu`/`showContext`/`reset`, plus `read()` which answers what `NSApp.mainMenu` actually holds.
- `positioner` plugin, nine presets: center, four corners and four edge midpoints, each read from the screen the window is on.
- `window-state` plugin, `save`/`restore`/`forget` plus `saveAll`/`restoreAll`/`forgetAll` across every tracked window.
- `updater` plugin, `check`/`download`/`install`/`relaunch` with sha256 and Ed25519 verification, an atomic bundle swap and an `open -n` relaunch.
- `single-instance` plugin, `acquire`/`release`/`activate`, with the runtime locking `app.id` at launch.
- `deep-link` plugin, `scheme`/`url`, `build.urlScheme` written into `CFBundleURLTypes`, and the launch URL claimed in `app.start()`.
- `autostart` plugin, `enable`/`disable`/`isEnabled` over a launch agent.
- `clipboard` image half, `readImage`/`writeImage` carrying PNG bytes, round-tripped through `readObjectsForClasses:[NSImage]`.
- `opener` plugin, `openPath`/`openUrl`/`revealItem`.
- `os` plugin, `info` (family, arch, version, uptime, executable extension), `locale` and `paths`.
- `shortcuts` plugin, `register`/`unregister`/`unregisterAll`/`isRegistered`/`list` over Carbon hot keys.
- `shell` plugin, `spawn`/`output`/`write`/`close`/`kill`/`list`, a stdin pipe, `shell-output` events bounded at 500 lines per stream, and a config allowlist.
- `logging` plugin, `setLevel`/`level`/`write`/`tail` with a trace level and rotation at 1 MiB into `app.log.1`.
- `dialog.save`, a save panel beside the open panel, shown as a sheet so an invoke issued while it is up is still answered.
- Linux platform, `src/platform/linux/` drives GTK3 and WebKitGTK through `bun:ffi`, resolving every symbol by hand-written prototype through C-side `dlopen`/`dlsym`, with `createPlatform(config, backend)` injecting a fake for tests.
- Windows platform, `src/platform/windows/` drives Win32 and WebView2 through ten C units joined in load order, with a named C helper per COM slot because a bare function pointer cannot reach one. The shim links nothing: TinyCC's PE import thunk jumped to `0xFFFFFFFFFFFFFFFF` on the first DLL call, so `12_win32.c` loads `kernel32`, `user32` and `ole32` with `LoadLibraryA` and binds twenty-five entry points with `GetProcAddress`, leaving only `_LoadLibraryA` and `_GetProcAddress` unresolved, and `shim_win32_ready()` names a missing export instead of calling a null pointer. The WebView2 loader is resolved the same way, so a machine without it costs one symbol rather than the whole shim.
- `loadPlatform` now dispatches `darwin`, `linux` and `win32`, each arm importing its own barrel, with a named error for anything else.
- TypeScript extensions, an `extensions` config key, `crust/extension` and `crust/extensions` exports, `crust build` embedding the imports plus `registry.register(…)` into the generated entry, and `crust dev` loading them from disk so the dev server runs the same files a build embeds.
- Zig, Rust and C extensions, `extensions/*.{zig,rs,c}` compiled to a dylib with `zig build-lib`, `rustc --crate-type cdylib` or `clang -dynamiclib`, emitted under the name `bun:ffi` later opens, with generated typed bindings and a `crust doctor` block naming a missing toolchain.
- `bun run e2e:native`, compiles a Zig and a Rust extension with the real toolchain, loads both in `crust dev`, and waits for the page's `window.crust.invoke` to reach each dylib and come back, so a dylib that fails to dlopen shows as a missing answer instead of a passing argv assertion.
- `crust package --format dmg|appimage|nsis`, `crust sign` and `crust notarize`, one line per format, exit 1 for a missing tool or certificate without throwing, so the other formats still build; `sign` refuses before reading the bundle rather than signing something it cannot verify.
- `crust doctor` extensions block, reusing the same `describeExtensions` report the extensions command prints.
- `examples/parity-probe` and `bun run e2e:parity`, a built app that proves each native surface at runtime, printing the surface's real answer rather than that it links.
- `bun run check:parity`, pins Tauri's official feature names against the parity rows, so a surface cannot vanish from the matrix unnoticed.
- CI gained `gate (ubuntu)` and `gate (windows)` jobs: each installs or finds the real libraries and runs that platform's own smoke against them, so a missing symbol is a job failure rather than a claim.
- `bun run e2e:linux`, a host-side driver that asks the OrbStack `ubuntu-sandbox` machine what it has, installs only the gap, streams the layer in, then runs the unit suite and the real-GTK smoke under `xvfb-run`.
- `bun run e2e:package`, builds a real `.dmg` from a compiled app, mounts it, checks the one-drag `Applications` link, verifies the checksum with `hdiutil verify`, and proves `crust sign` refuses without a certificate while leaving the bundle's hash and seal untouched.
- `bun run e2e:appimage`, builds a real AppImage on Linux and asserts the artefact rather than the line it prints: an ELF with the AppImage type-2 magic, an executable bit, a size floor, and the AppDir `--appimage-extract` gives back, `AppRun`, the binary it names, the desktop entry and the icon; `gate (ubuntu)` installs `appimagetool` and runs it.
- `bun run e2e:package:nsis`, builds a real installer on Windows, runs it silently with `/S` into a temp directory, and asserts the installed executable and uninstaller, in its own `package (windows)` job so the WebView2 smoke can neither mask it nor be masked by it.
- Docs, fifteen surface guides, `reference/platforms`, and the parity matrix at 42 rows.

### Changed

- `src/plugins/index.ts` split into `barrel-{core,platform,data,system}.ts`; all 81 value exports are preserved and `barrel.test.ts` lists every one, because an ambiguous `export *` drops a name from the namespace silently.
- `src/cli/index.ts` reduced to dispatch; `parse.ts`, `usage.ts` and `commands.ts` now own argv, help text and the name-to-handler map, and a test asserts every command appears in `--help`.
- `src/runtime.ts` split, `StartAppOptions` moved to `src/runtime-options.ts`, and extensions are registered in `startBridgeFor` so they land in the same table the bridge serves.
- `navigation`, `findinpage`, `downloads`, `network`, `crash-reporter` and `i18n` moved from module-only to registered by the macOS runtime and exported from the split barrels; no parity row carries "module only" any more.
- `fs` rewritten around `fs-scope.ts`; `shell` rewritten around `shell-args.ts`, `shell-stdin.ts` and `shell-stream.ts`; `updater` split into manifest, signature, node and install modules.
- `menu` now reads back through `menu-read.ts` and `98_menu_read.c`, so the command answers AppKit's state rather than the request it sent.
- `shortcuts` maps accelerators to Carbon key codes in `shortcut-keycodes.ts` and exposes a `dispatch` seam, which is what the parity probe fires.
- The parity page went from 32 to 42 rows, 32 same, 8 via Bun, 2 partial, none module-only, because crash reporting became `same`: the runtime starts the guard and a compiled binary re-runs its own executable in guard mode, so an app takes no step. The ten Tauri-less surfaces print as `unlisted 10` rather than failing the check.
- `crust build` embeds extensions in the generated entry, and a build with no extensions stays byte-identical to the pre-change wrapper.
- Single-file mode now refuses a project that has extensions, naming the file it found and the `crust dev --dir <project>` command that can carry it, instead of dropping the extension silently.
- `examples/parity-probe` proofs split by area (`proofs-window`, `proofs-keypress`, `proofs-system`, `proofs-update`, `proofs-data`, `proofs-io`, `proofs-state`), so a proof is a file rather than a growing `main.ts`.

### Fixed

- The crash record is written through a variadic `open` declaration; the fixed three-argument prototype made TinyCC drop the mode, so the file landed `0000` and the guard read it as `EACCES`.
- `store.save` writes a temporary file and renames it, so a crash mid-write leaves the previous `store.json` intact instead of a truncated one the next read would quarantine.
- `startCrashGuard` truncates the record before arming, so an earlier run's crash cannot be reported as this one's.
- `downloads` and `fs.scope` resolve a destination before the containment check, so a sibling whose name merely starts with the data root is refused instead of accepted.
- `crash-reporter` catches the guard's refusal at registration, so an app answers a named refusal instead of dying before a window exists.
- `dock.setBadge("")` no longer throws `bun:ffi cannot convert argument to 'ptr'`: `bytesOf` answers `{ address: 0, length: 0 }` for an empty label instead of handing `ptr()` a zero-length buffer, and the probe now prints `dock badge="…" read="…" cleared=true`.
- A crust window now appears in AppKit's accessibility tree for other processes. AppKit lists only windows on the active Space, and a window joins that Space only when its app is active, while `-[NSApplication activate]` is silently refused for a process LaunchServices did not launch, which is how `crust dev` and the parity harness run. `window-create.ts` sends `-activateIgnoringOtherApps:` when the app is not already active, guarded on `isActive` so a second window does not pull the app forward; a directly-executed app cannot become active through `activate`, which is why the pre-14 call is the one used. Measured on the same window from a separate trusted process: `external=windows:0,children:-1` before, `external=windows:1,children:4` after. Because that activation takes focus whenever the app is not frontmost, the policy is now `app.activate`, defaulting to `always`.
- The generated extension entry registered `undefined`, it emitted a default import and then passed `extension0.default` to `registry.register`; it now passes `extension0`, and a test executes the generated entry against the real registry so the shape cannot regress.
- `crash-reporter` works inside a compiled binary, which is the only place it matters: `import.meta.path` is `/$bunfs/root/…` there, so the guard is now the app's own executable relaunched with `CRUST_CRASH_GUARD` in the environment, recognised before the single-instance lock touches argv. A real `SIGSEGV` produced `last-crash.json` with signal, code and address, both artefacts `0600`.
- The single-file wrapper runs the guard check before importing the user's module, so a guard launch of a `crust build page.html` binary exits 0 having written nothing instead of evaluating the app a second time.
- `updater.install` replaces only the bundle this process is running, resolved from `process.execPath`, and refuses a symlink even to its own bundle: `rename` replaces the link and leaves the app in place, so the old code answered `ok:true` having updated nothing. `relaunch` still accepts that symlink, because starting it does start the bundle.
- `updater` can install a real update again: `download` verifies the archive's sha256 and signature, extracts it, and records both digests, so `install` compares the tree instead of trusting a path; zip only, by magic bytes, with zip-slip refused over the whole directory before a byte is written.
- The Windows COM handler's vtable was a static initialiser holding code addresses, which an unrelocated read turns into `0xFFFFFFFFFFFFFFFF`; it is filled at run time now, because an assignment is not a relocation.
- Windows slot 37 was documented as `Navigate`, but against the published `ICoreWebView2` declaration order `Navigate` is the fifth method and 37 is `GetBrowserProcessId`, so navigation wrote a process id over the URL. Every index is a named `SHIM_SLOT_*` with the order it was checked against, and a test re-derives each one from a transcribed method list.
- The Windows controller is created inside the environment's completion callback, because `UI_E_WRONG_THREAD` (`0x802A000C`) is what `CreateCoreWebView2Controller` answers on any thread but the one that created the object, the frame that owns it is the callback, not the export that started the environment.
- Every Windows vtable call was declared to return a 64-bit value while the method returns an `HRESULT`, so the undefined top half of RAX could read `S_OK` as a failure; the six calls that answer an `HRESULT` are `int` now, widened only where stored.
- The shim's `cc()` answer, `{ symbols, close }`, was cast straight to the platform type, so every call was `undefined` and the smoke died on `shim_com_init`; one unwrap reads it now, and a test drops a symbol from the map to prove the guard bites.
- `crust build` signed with `codesign` on every platform, so every Linux build died `Executable not found in PATH: codesign`; signing is darwin-only now, and the icon goes through `sips` only there, so a Linux artefact carries the PNG instead of a `.icns` only an Apple bundle reads.
- The installer looked for its tool with `which`, which Windows does not have, so an installed NSIS was never found; it asks `where` on win32.
- The NSIS script installed under `$PROGRAMFILES64` while requesting the user execution level, so no elevation ever happened and `SetOutPath` would fail for every real user; it installs under `LOCALAPPDATA` Programs now, the per-user shape VS Code and Discord use.
- The installer's size line shelled out to `du -sk`, and a machine without `du` answers ENOENT, which killed the build; it falls back to a recursive logical sum.
- `crust build` stat'd `dist/crust-app` while Bun appends `.exe` on Windows, so a successful compile read as a missing binary.
- `put_Bounds` takes the `RECT` by reference, the signature says `put_Bounds(RECT bounds)` and a 16-byte struct crosses x64 by pointer, so the parameter is declared as a pointer and the address is passed, which is the call the ABI already makes; by value would leave the sequence to TinyCC's struct codegen.
- A completion handler's out-parameter is borrowed and the shim never AddRef'd it: WebView2 drops its reference when `Invoke` returns, so the environment was freed under it and the controller read `0xffffffff` where its vtable belongs; `handler_invoke` AddRefs through the guarded vtable before storing, and stores nothing when the refcount is 0 or -1.
- `shim_wchar target[2048]` is 4096 bytes of local, which with TinyCC's 32-byte scratch makes a 4128-byte frame, and at 4096 TinyCC stops emitting the inline prologue and emits `call __chkstk`, which nothing in this unit's link set defines, so the call landed in a relocation filled with `-1`. The crash reports named WebView2's DLL twice because of a shared `.pdata` record; the function that died was crust's own, at its first instruction. `frame.test.ts` now fails the gate for any local array that reaches 4096 bytes.
- `CoInitializeEx` was declared to return 64 bits while an `HRESULT` is 32, so the undefined top half of RAX could read `S_OK` as a failure and `start()` could refuse a healthy machine; the widening stays at the export, and a test asserts a width verdict for every declared entry point.

### Security

- The bridge's origin gate admits a request that carries the right token and no `Origin` at all, because WebKitGTK's `EventSource` sends none on a same-origin GET and refusing a null one killed the whole event stream on Linux; the token is the credential, a foreign `Origin` is still 403, and a missing token is still 401.
- `network` matching folds both sides to lower case on darwin and win32, where the filesystem compares case-insensitively, so a `block` rule cannot be dodged by changing the case of a host or path; Linux keeps the byte-wise compare, because `/Etc/Hosts` and `/etc/hosts` are two files there.
- A request URL at or over the handler's 2047-byte buffer is blocked and logged rather than matched on a truncated prefix, and the darwin adapter reads `NETWORK_URL_LIMIT + 1` bytes so the check sees every byte the handler holds, until then it compared an already-truncated string, so the fail-closed branch could never fire.
- `shell.spawn` canonicalises the allow list once, so _what_ may run is decided by that list as an absolute real path and a `/tmp/echo` the page planted no longer satisfies `echo`; only a relative path is also held inside `cwdRoot`, and `program-not-allowed` or `cwd-not-allowed` answers before any process exists. Containment was tested first, which refused a program the host had allowed wherever it lives.
- The `fs` scope store is not addressable from a page, the store's own canonical path is refused by name before the file is read, and `fs.scopeAllow` refuses unless the host built the plugin with `grants: "page"`, because the store is exactly where a page may write and a page-reachable grant is a page-reachable boundary.
- `updater` installs only an artifact verified in the same run, takes the Ed25519 key from config rather than the page, restricts schemes to https with `file:` an explicit opt-in, and pins `install` and `relaunch` to this app's own bundle.
- `stronghold` refuses a store whose recorded KDF iteration count is not a positive integer before a key is derived from it, and refuses one above `KDF_MAX_ITERATIONS`, the floor was there and the ceiling was not, so a crafted file could pin a derivation for as long as it liked.

### Removed

- The page-serving `crust://` scheme on Linux, `35_scheme.c`, `scheme-page.ts` and the backend `registerScheme`/`register` member are deleted, because darwin never had one and `urlScheme` belongs to the app's own deep links.
- The page-serving `crust://` scheme on Windows, removed the same way, so a window navigates on the URL it was created with, which is the value darwin hands to `-loadRequest:`.

### Limits

- Linux is proven end to end on real GTK3 + WebKitGTK 4.1 under Xvfb: `bun run e2e:linux` on `ubuntu-sandbox` (Ubuntu 25.10 arm64) prints `e2e:linux: PASS` with both sonames loading, `gtk_init_check` returning 1, a real `GtkWindow` and `WebKitWebView` shown, the document reaching `FINISHED` with its title read back through `webkit_web_view_get_title`, page JS running, `window.crust.invoke` answering through the app's own bridge, the event stream and `crust:ready` arriving, a failed load reported rather than swallowed, and `quit()` exiting 0; the unit suite is green on that machine.
- What Linux still does not prove: window-close pruning, multi-window and packaging are untested there.
- Windows is green on CI: `gate (windows)` compiles the shim, creates the window, class, environment and controller on one thread, navigates to `about:blank` and pumps, and `package (windows)` proves the installer, so the hand-built COM object is exercised rather than asserted.
- On Windows every vtable index is derived from the published `ICoreWebView2` declaration order and is now exercised against a live object, and the hand-written `WNDCLASSEXW`/`MSG` sizes still have no header to agree with.
- The Windows smoke prints every stage with its own `HRESULT` and the calling thread, so a failure names the call; it has not yet reached a loaded document, page JS or `invoke`.
- All three installers are proven by artefact: `e2e:package` builds a `.dmg` on macOS, `e2e:appimage` an AppImage on Linux, and `e2e:package:nsis` an installer on Windows that installs silently and asserts the tree it leaves. NSIS writes no icon here, so the installer carries the stock one.
- Notarization is code-complete but unproven: it needs a Developer ID Application certificate and a `notarytool` credential, and both `crust sign` and `crust notarize` exit 1 before any bundle lookup rather than pretending, `sign` naming `CRUST_SIGNING_IDENTITY` as the variable to set.
- `network` intercepts only requests under its own `crust-net` scheme; a page served from the bridge URL is not intercepted, and a `WKURLSchemeHandler` has no pass-through.
- `findinpage.matches` is 0 or 1, never a total, because `WKFindResult` carries only `-matchFound`; `clear()` refuses naming the private `-_clearFindIndicator`.
- `crash-reporter` is registered only on macOS: the handler that writes the record is `platform/darwin/crash.ts`, and the runtime's non-darwin plugin list omits it, so a page on Linux or Windows has no `crash-reporter` command at all.
- A physical key press reaching a Carbon hot key is unproven: the probe fires the adapter's `dispatch` seam, which proves the grab was accepted and the process-side chain, not the window server's table.
- `downloads`, `findinpage` and `navigation` resolve their webview from `windowLabels()[0]`, so they act on the first window only; a second window is not covered.
- `i18n.setLocale` is in-memory because macOS owns the language list; a single-file build carries no extensions, and now says so instead of dropping them.
- `minWidth`/`minHeight` do nothing on Windows (`WM_GETMINMAXINFO` is unhandled), and no DPI-awareness declaration exists in that layer, so bounds come from `GetClientRect` in physical pixels.
- On Windows the shim keeps one global webview pointer beside its per-window table, so `Navigate` drives the last-attached webview, and closing a window neither decrements the count nor clears it, so eight closes end all attaching.
- `crust build` has no native compile step, so a standalone binary looks for its Zig or Rust dylib under `$bunfs/root` and dies; native extensions are a `crust dev` feature until the bundle learns to carry them.

## [0.1.21] - 2026-11-15

### Added

- Single-file `.html` mode, `crust dev page.html` and `crust build page.html` copy the document verbatim as `index.html` instead of treating it as a module entry.
- A docs site under `site/`, built on `@ui-sdk/react` and deployed at `crust.jyz.land`.

### Changed

- The install page pins `bunx crust@v0.1.21` rather than a floating version.
