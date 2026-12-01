# Report — Dock icon, menu Quit and Cmd+Q with no window open

Branch `fix/lifecycle-quit`. All answers are for the tree at this report's HEAD.

## Questions

1. **Drain site.** The drain runs. `src/app-watch.ts:20` sets `LIFECYCLE_CHECK_INTERVAL_MS = 250`;
   `src/app-watch.ts:158-161` is the interval and `source.take()`. It is installed by
   `src/app-watches.ts:27-29`, called from `src/app.ts:162-170` after `ready` and `pump`. The timer
   is unref'd (`src/app-watch.ts:188`), but the pump's ref'd `setTimeout` chain keeps the process
   alive, so the drain ticks. The old code did drain; the bits reached listeners. The failure was
   what the drain did with a `before-quit` bit, not that it never read one.

2. **Reopen handler.** There was none in the runtime. `site/app/docs/guides/lifecycle/page.mdx:31`
   described `reopen` as an event an app handles; `:34` said the source "supplies `activate` and
   `reopen`" without promising a window. So a Dock click recorded a bit, the event fired, and with
   no app listener the process sat with no window — exactly the report. Contract after this fix:
   the runtime creates the configured windows when no `reopen` listener exists; an app that
   registers one replaces that default. Implementation: `src/app-watches.ts:41-44` installs the
   default listener after `main.ts`, `src/app-windows.ts:105-116` creates only missing windows
   (or one `main` window for an app with no configured windows), so a still-open label is never
   passed to `createWindow` twice.

3. **Settle path.** Old: `watchLifecycle` called `source.settle()` in a `.finally` after the
   `before-quit` fan-out (`src/app-watch.ts:193` before this change), which reached
   `crust_lifecycle_settle` (`src/platform/darwin/lifecycle.ts:28`) and
   `replyToApplicationShouldTerminate:YES` in `src/platform/darwin/shim/117_lifecycle.c` (old
   `:94-104`). The C delegate returned `NSTerminateLater` (old `:45`) **before** that reply was
   ever sent. That is the root cause: `NSTerminateLater` makes AppKit spin a nested run loop
   waiting for the reply, and Bun's JS timers do not run inside it. The 250 ms drain that owed
   the reply could therefore never tick. All three Quit routes converge on
   `-terminate:` → `applicationShouldTerminate:` → the same stuck wait. New: the C delegate
   returns `NSTerminateCancel` (`src/platform/darwin/shim/117_lifecycle.c:45`), the drain calls
   `onBeforeQuit` (`src/app-watch.ts:175-177`), which is `() => this.quit()` (`src/app.ts:169`).
   `app.quit()` runs the one shared sequence — `before-quit`, `will-quit`, log/frame flush — then
   `DarwinPlatform.quit()` sets `crust_lifecycle_terminating` and sends `-terminate:` again, which
   now returns `NSTerminateNow` (`117_lifecycle.c:40`, `:89`, `platform.ts:174-185`). A no-listener
   quit terminates; a throwing listener is named and cannot block (`emitGuarded`,
   `src/app-watch.ts:112-120`). `settle` is kept for ABI but is a no-op (`117_lifecycle.c:95`), so a
   stale reply can never end the app before its listeners run.

4. **Delegate timing.** Not late. `src/app.ts:151` calls `platform.start()`, which brings AppKit up
   and installs the menu (`src/platform/darwin/appkit.ts:9-41`, menu install at `:36`). Then
   `src/app.ts:153` calls `installLaunchDeepLink()` → `installDeepLinkHandler()` at
   `src/platform/darwin/deep-link.ts:117-123`, and only then are windows opened (`src/app.ts:154`).
   `crust_deeplink_install` adds the four lifecycle methods to the one delegate class
   (`src/platform/darwin/shim/95_deeplink.c:90-98,106-128`). A Cmd+Q during startup could reach
   AppKit before the delegate exists, but that is not the reported state and is not what the fix
   changes.

5. **Menu wiring and policy.** The Quit row sends `terminate:` with key equivalent `q`
   (`src/platform/darwin/shim/55_menu.c:180`); its presence is read back at `55_menu.c:156` and
   `shim_menu_ready` at `55_menu.c:155-160`. `startAppKit` sets `setActivationPolicy:` to `0`
   (`NSApplicationActivationPolicyRegular`) at `src/platform/darwin/appkit.ts:24`, so there is a
   Dock tile and a menu bar — no Accessory/Prohibited policy to explain the symptom. The menu and
   Cmd+Q were wired correctly; they stalled in the delegate's deferred reply, same as Dock Quit.

## Fix

Smallest change that satisfies the three required behaviours: stop deferring termination on the
AppKit thread, make the drained bit drive the existing `app.quit()` path, and give the runtime a
default `reopen` handler. Files changed: `src/platform/darwin/shim/117_lifecycle.c`,
`src/app-watch.ts`, `src/app-watches.ts` (new), `src/app-windows.ts`, `src/app.ts`,
`src/app-types.ts`, `src/platform/darwin/lifecycle.ts`; tests in `src/app-lifecycle.test.ts`,
`src/app-lifecycle-quit.test.ts` (new), `src/app-windows.test.ts`,
`src/platform/darwin/lifecycle.test.ts`; the error branch moved
to `src/app-lifecycle-errors.ts` (new) to keep every file at or under 200 lines. `site/` and
`docs/agents/lifecycle.md` were left to their owning lane: the lifecycle guide still describes
the old deferred handshake and needs a follow-up doc edit. The override is documented at
`src/app-watches.ts:38-40`.

Nothing runs on the AppKit thread but a bit write and a constant return; the C unit no longer
calls `objc_msgSend` at all on the terminate path.

## Reference

Followed the split in Rune (`~/dev/experiments/rune/crates/rune/src/quit/mac.rs:33-37` and
`~/dev/experiments/rune/crates/rune/src/platform/reopen.rs:98-118`): the delegate only records and
answers AppKit, the runtime decides and performs the quit/reopen on the event loop. Rune returns
`NSTerminateNow` immediately; crust must still let `before-quit` listeners finish, so it returns
`NSTerminateCancel` and lets JS call `app.quit()` — the same choice Bunkit documents at
`research/bunkit.md:312` ("returns NSTerminateCancel so JS gets a chance to unwind, save state and
shut the loop down itself"). Tauri's tao delegate (`~/dev/resources/tauri/tao/src/platform_impl/macos/app_delegate.rs:153-159`)
confirms the reopen callback belongs on the app delegate.

## Proof

Hermetic, no GUI and no process left behind:

- `bun test src/app-lifecycle.test.ts src/app-lifecycle-quit.test.ts src/app-windows.test.ts
  src/app-run.test.ts src/app-quit-page-events.test.ts src/platform/darwin/lifecycle.test.ts` —
  **27 pass / 0 fail / 61 expect calls**. It covers a no-listener native quit driving one quit,
  a throwing listener still quitting, exactly one `before-quit` fan-out, a Dock click recreating
  only missing windows, and an app's own `reopen` listener replacing the default.
- `src/platform/darwin/lifecycle.test.ts` compiles the two C units with probe wrappers and calls
  the IMPs directly — nothing installs a delegate or opens a window. The compiled delegate answers
  `NSTerminateCancel` (0), records the before-quit bit, ignores a stale settle, answers
  `NSTerminateNow` (1) after `crust_lifecycle_immediate()`, and records the reopen bit.
- `bun check` — 1,448 files, no type errors. `bun run check:lines` — pass, no file over 200 lines.
- `bun run verify:package` — **PASS 47 checks**, tarball 932.3 KiB, shipped shim compiles.
- `bun run e2e:window` — **PASS 64/64 assertions in 4.6 s**; the app exited 0 on its own after the
  last window closed (2.98 s), no survivor process, scratch removed. This proves the
  `window-all-closed` and second-`terminate:` path on a real macOS bundle with focus restored by
  the harness; it does not synthesise a Dock click, a menu click or Cmd+Q.

Only-on-device assertions: the Dock tile's right-click Quit item and a physical Cmd+Q keypress
cannot be driven hermetically — `testing.key` dispatches a DOM `KeyboardEvent`, and no API opens
the OS Dock menu. The compiled C probe plus the e2e's real `terminate:` exit stand in for them:
all three user actions reach the same `applicationShouldTerminate:` method that the probe proves
now returns Cancel without blocking and lets JS finish the quit.

Full suite `bun run test` — **3,358 pass / 1 skip / 0 fail / 10,962 expect calls** across 554
files in 74.55 s. A perf-diff test prints a `frame.p95 20 → 30 ms` informational regression line but
does not fail the suite; it was measured while the e2e and package gates ran concurrently, so it
is contaminated load, not this change.
