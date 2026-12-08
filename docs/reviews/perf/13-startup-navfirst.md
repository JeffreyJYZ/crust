# Startup, navigation first

Measured 2026-12-08 in the worktree `~/dev/worktrees/crust/startup-navfirst`, branch
`perf/startup-navfirst`, on top of `origin/main` (`ba1892f2`), following the floor lane's proof
(`12-startup-floor.md`, branch `perf/startup-floor`) that the floor is under the 10 ms objective.

## The new order

Before, `DarwinPlatform.start()` ran `finishLaunching` and installed the default menu bar, and the
first window then ordered itself front and only afterwards issued `loadRequest`. Now:

1. shim load, `NSApplicationLoad`, `sharedApplication`, activation policy (unchanged, `start()`)
2. config read and validation, single-instance lock, bridge bind (unchanged, `startApp`)
3. window build: `NSWindow`, `WKWebView`, content view, Auto Layout, collection behaviour
4. `loadRequest` (content-world bridge installed first, so it is in place for the first script)
5. `finishLaunching` and the default menu install, once per process (`finishAppKit`)
6. `orderFrontRegardless` (and the key send, then activation when the config allows it)
7. mounts, `ready`, pump (unchanged)

`finishAppKit` is idempotent and process-wide, because `NSApplication` is a singleton. A
`DarwinPlatform` built with `finishAtFirstWindow` (what `loadDarwinPlatform`/`loadPlatform` pass)
defers it to the first window; any other construction keeps the old immediate finish, so probes and
the testing harness are untouched. `ready` still fires only after every mount.

## The budget, paired before and after

`bun scripts/perf/startup-budget.ts --runs 11`, once on the untouched branch and once with the
reorder:

```
before: {"bareP50":615.41,"platformP50":949.49,"appP50":1236.77,"overheadP50":234.84,"overheadP95":334.08,"appOverheadP50":497.05,"appOverheadP95":2493.94,"runs":11,"load":7.52}
after:  {"bareP50":329.09,"platformP50":390.88,"appP50":548.35,"overheadP50":64.64,"overheadP95":82.96,"appOverheadP50":218.99,"appOverheadP95":260.27,"runs":11,"load":3.59}
```

Both runs are contaminated by the repository's own definition (one-minute load above 2.0), and
both still fail the 10 ms p95 budget, as the floor lane predicted for the current arm. The after
run is lower on every arm and percentile, but it ran at half the load, so the drop is not
attributable to the reorder alone; the platform arm, which only shares the moved raise, fell by as
much. The honest reading is the floor lane's: the reachable floor is a few milliseconds, and this
machine's noise is larger than the effect. A version-alternating pair, the way `startup-floor.ts
pair` alternates arms, is what would separate them.

Correction (2026-12-09): the app arm in both runs above used the startup fixture with
`testing.space: "own"` and the harness hold, so `appOverheadP50` 218.99 included probe-only Space
placement, a SkyLight unit compile, Space reads and a move that a default app never pays. The
validity experiment measured that at 118.3 ms of the 209.5 ms app overhead over twelve pairs; the
same hold with no Space placement was 109.1 ms, and a visible, never-activated window with no hold
was 91.3 ms, with the frontmost app unchanged in 12 of 12. The fixture now leaves the window on the
current Space with no hold, and `bun scripts/perf/startup-budget.ts --runs 11` on it reports
`appOverheadP50` 106.58 and `appOverheadP95` 135.13 (start load 1.97, end 6.52 from the run's own
launches). Read 218.99 as the Space-inclusive figure, not as the app's cost. The Space arm stays
measurable with `bun scripts/perf/startup-app.ts measure --space`.

## The menu-visible and pixel proof

`probe-run -c 'timeout 40 bun scripts/perf/startup-first-show.ts'`, one process, the real
`DarwinPlatform` with the finish deferred, a served page, the window moved off every display
immediately after it is ordered, never activated:

```
{"menuAtStart":0,"barAtStart":"none","menuAfterShow":1,"menuItems":2,"visible":1,
 "occlusionState":8194,"occlusionDisabled":true,"painted":true,"captured":true,
 "pixels":{"width":480,"height":384,"centre":"#f2e8d5",
   "colours":[{"hex":"#1f8cbe","share":61.7},{"hex":"#f2e8d5","share":20.8},{"hex":"#272727","share":14.4}, ...],
   "distinct":53,"transparent":0.4,"expected":{"page":true,"block":true}},"load":3.8}
```

- No bar exists at start (`menuAtStart` 0, `barAtStart` none); after the first window exists the
  bar is ready with its two items, and the window is visible (`occlusionState` 8194, the visible
  bit). `window-create.test.ts` pins the order `loadRequest` then `beforeShow` then the raise, and
  `appkit-deferred.test.ts` pins start-leaves-it-absent, finish-installs-once.
- The capture is the window server's own composited image at 2x scale (480x384 for 240x160), the
  same colour profile the floor lane reported for its window: `#1f8cbe` 61.7% and `#f2e8d5`
  20.8%, centre `#f2e8d5`, both page colours present. So the reordered window still composites the
  page itself, not an empty backing.

## Gate

- `bun check`: no type errors (1,763 files).
- `bun run check:lines`: PASS.
- Targeted tests this turn, none starting AppKit: `window-create`, `window-order`,
  `menu-default-identity`, `app-windows`, `app-run`, `app-loop-platform` (33 pass).
- Earlier in the same session, the wider targeted set (`app-*`, `runtime-*`, `menu*`,
  `appkit-deferred`, `window-*` under `src/platform/darwin`, `src/plugins/menu*`) passed 329 tests
  across 76 files; `check:parity` passed as well. Left to CI per the owner's instruction: the full
  suite, every e2e, and the AppKit-starting tests that were not re-run this turn
  (`appkit-deferred`, `menu-startup-lazy`, the live menu and snapshot suites).
