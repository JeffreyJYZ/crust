# Brief — Dock icon, menu Quit and Cmd+Q do nothing when no window is open

Repo: `/Users/jyz/dev/worktrees/crust/merge-main`, branch off current `main`. One tree, no worktree.

## Symptom, reported against 0.2.29

With no window present:

- clicking the Dock icon does not activate or create a window;
- right-click → Quit on the Dock tile does not quit;
- the menu bar's Quit does not quit;
- Cmd+Q does not quit.

The app stays alive with no window. That is a user-facing defect: an app with no window must still respond to
its own Quit command, and a Dock click must reach the app.

## What the code already has, so do not re-invent it

`src/platform/darwin/shim/lifecycle.c` installs four delegate methods on the deep-link delegate class:

- `lc_should_reopen` records `CRUST_LC_REOPEN` and returns 1 ("handle a Dock click even with no visible window").
- `lc_should_terminate` records `CRUST_LC_BEFORE_QUIT` and returns **2 (NSTerminateLater)**, deferring the quit
  until JS calls `crust_lifecycle_settle`. There is a `crust_lifecycle_terminating` flag that answers
  **NSTerminateNow** once the process is quitting on its own terms.
- `crust_lifecycle_take` drains the four bits; `darwinLifecycleSource` maps them to `activate`, `before-quit`,
  `will-quit`, `reopen` AppEvents.

So the native side looks complete. Suspect the JS side first.

## Questions, each answered with `file:line`

1. **Is the drain ever called?** Find who calls `platform.lifecycle().take()` and at what cadence. If nothing
   drains on the pump tick, the bits accumulate and no listener ever runs — say that plainly with the line that
   proves it.
2. **Does anything listen for `reopen`?** Trace what an app does with the `reopen` AppEvent. If the runtime
   raises the event and no handler exists, a Dock click records a bit and does nothing — say whether the
   contract is "the app must handle it" or "the runtime should create/show a window", and quote the docs.
3. **Who calls `settle()`?** If no `before-quit` listener calls it, the deferred `NSTerminateLater` is never
   answered and AppKit waits forever — which would explain Cmd+Q doing nothing. Prove whether a default
   settle-on-no-listener path exists. If the app must opt in, that is the defect: a quit with no listener
   should terminate, not hang.
4. **Is the delegate installed before the first quit can arrive?** `installDeepLinkHandler` installs it; if it
   runs late, a Cmd+Q during startup reaches AppKit's default (which may do nothing without a delegate).
5. **Menu wiring**: find the Quit menu item. Does it send `terminate:` to `NSApplication`, and is the app's
   activation policy `Accessory`/`Prohibited` (which changes Dock behaviour)? Quote the policy set at startup.

## Fix

Whatever the answers, the contract must be:

- a Dock click with no window reaches the app, and the default behaviour creates or shows a window rather than
  silently recording a bit;
- Quit from the Dock, the menu bar and Cmd+Q all terminate, even when the app registered no `before-quit`
  listener — deferring is for a listener that exists, and a quit with none must settle immediately;
- nothing on the AppKit thread blocks or throws.

Prefer the smallest change that satisfies all three. If the true fix needs a default `reopen` handler in the
runtime, add it with a documented override so an app can replace it.

## Proof

- Hermetic tests: no-listener terminate settles; a reopen with no window calls the default create/show path;
  a listener that throws still lets the app quit.
- Then run the existing macOS e2e that owns this path (`e2e:window` exercises `window-all-closed` and quit,
  `e2e:single` may too), and report real numbers.
- If a real app launch is needed to prove Dock behaviour, do not launch one that can take focus; say which
  assertion can only be shown on device and which stand in for it.

## Reference

Find how another project wires the app delegate for reopen and terminate — a local clone under `~/dev` or an
upstream repo (Tauri's `tauri-runtime-wry` macOS path, or an Electron/NAppKit equivalent). Name the project and
file, and follow its split of "delegate records, runtime decides".

## Rules

- `rg` not `grep`/`find`, scoped paths. No `sed`, no ad-hoc `python3`.
- `bun fmt` on your own paths only. Every file ≤200 lines.
- No GUI launch, no cursor movement, no process left behind, no caffeinate.
- Own `src/platform/darwin/**`, `src/app*.ts`, `src/runtime*.ts` and your tests. Another lane is renaming the
  shim `.c` files — if you must edit one, name the stem only and say which, so the coordinator can reconcile.
- No commit, no push, no CI watch.
- Write `docs/plan/lifecycle-quit/00-report.md` and reply with 8 lines: the drain site, the reopen handler,
  the settle path, the root cause, the fix, the gates.
