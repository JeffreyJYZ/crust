# Startup attribution: where the app arm's time goes

This is the stage breakdown behind the real-app arm of the startup budget
(`scripts/perf/startup-budget.ts`). On the corrected harness the app arm measured
`appP50` 522.6 against `platformP50` 396.8 and `bareP50` 313.9, so `startApp` adds
about 120 ms over the platform path and nearly 205 ms over the AppKit floor, against a
10 ms objective. Nothing had attributed that 120 ms. This report does, with measured
stages, not estimates.

## Conditions

The machine was never quiet. The owner's own apps were running the whole time: load
average moved between 2.4 and 5.9 over the runs, and every sample is marked
`contaminated: true` by the harness's own 2.0 threshold. The absolute totals moved
with the load (app-arm totals across the ten kept runs range 479 to 719 ms), while the
ordering and the shares of the stages held in every run. Read the table as shares,
and read any single total as contaminated.

The fixture stayed non-activating throughout: `activation: "none"`, `space: "own"`,
`activate: "never"`, and no `orderFrontRegardless` anywhere in the path. Nothing took
the owner's focus.

## Method

`performance.mark` calls gated behind `CRUST_STARTUP_MARKS=1` were placed along the
real app path, and the driver merged every mark into the sample JSON the arm already
writes (`performance.timeOrigin + entry.startTime`, so they share the page anchors'
epoch clock and the driver's `processStart` subtraction). The page anchors
(`navAt`, `readyAt`, `firstRafAt`) come from the fixture page itself.

The marks were carried by `src/runtime.ts`, `src/app.ts`, `src/app-loop.ts`,
`src/app-windows.ts`, `src/plugins/index.ts`, `src/runtime-plugins.ts`,
`src/runtime-crash-start.ts`, `src/platform/darwin/platform.ts`,
`src/platform/darwin/window-create.ts`, `src/platform/darwin/space-window.ts`, the
fixture entry and probe, the app-arm driver and the budget arm launcher.

**All marks were temporary and are not in the committed branch.** They were removed
before the commit; the branch carries this report and the raw samples only. The
library is back to its documented behaviour, byte for byte.

Ten app-arm runs back the table (two `--runs 5` budget rounds, kept because
`CRUST_STARTUP_MARKS=1` suspends the sample cleanup). The plugin barrel's own import
cost is a differential instead of a mark: five runs of the app arm against five runs
that preload `src/plugins/index.ts` before the runtime (a mark inside the barrel can
only fire after its whole graph has evaluated, so it can bracket nothing). All
figures are medians.

## Start to `startApp`

| Stage | ms |
|---|---:|
| driver module load to first line | 5.0 |
| conditions snapshot (harness) | 16.0 |
| runtime module import, whole graph | 28.0 |
| of which the plugin barrel (differential) | ~17 |
| **process start to `startApp` entry** | **49.8** |

## Inside `startApp` (entry to returned)

| Stage | ms |
|---|---:|
| crash-guard marker check | 0.0 |
| config load and validate | 0.7 |
| logger | 0.1 |
| single-instance claim | 0.7 |
| darwin platform load (module import 4.8, create 0.1) | 5.0 |
| **plugin build** | **85.5** |
| of which darwin adapter imports | 3.9 |
| of which testing adapter (`CRUST_TEST` only) | 10.9 |
| of which crash guard spawn | 2.7 |
| of which crash guard arm | 1.1 |
| of which core map | 53.3 |
| of which the tray factory inside it | 53.2 |
| of which plugin array construction | 9.1 |
| document root and index read | 0.2 |
| attach | 0.0 |
| entry resolve | 0.1 |
| entry import (contains the whole `app.run()`) | 215.8 |
| **`startApp` entry to returned** | **301.9** |

## Inside `app.run()` (entry to first `createWindow`)

| Stage | ms |
|---|---:|
| bridge factory | 1.2 |
| of which mount, registry register | 0.1 |
| of which bind | 0.8 |
| **`platform.start()`** | **28.4** |
| launch deep link | 2.0 |
| **`app.run()` entry to first `createWindow`** | **32.2** |

## Window creation (`createWindow` to navigation issued)

| Stage | ms |
|---|---:|
| native window and webview construction | 46.7 |
| order and activate | 11.9 |
| content world bridge and `shim_webview_load` | 25.5 |
| **total** | **84.7** |

## After navigation is issued (to first frame)

| Stage | ms |
|---|---:|
| **our remaining work, `loadIssued` to hold done** | **102.0** |
| of which Space placement, choose and move | 76.4 |
| of which SkyLight load (default argument, every app) | 2.4 |
| of which ready emit | 0.1 |
| of which first pump pass, Cocoa events | 19.1 |
| of which `startApp` returned to hold done | 4.0 |
| **wait on WebKit, hold done to page script** | **152.5** |
| page script to load event | 0.0 |
| load event to first rAF | 1.0 |
| **navigation issued to first frame** | **253.9** |

The median total, process start to first frame, is 506.8 ms.

## The three largest stages

1. **The WebKit first document: 152.5 ms, a wait, not crust work.** This is the gap
   between the harness releasing the occlusion hold and the page's own script running:
   WebKit starting its web content process, fetching the document from the bridge and
   parsing it. Nothing crust executes sits in it. It also cannot begin until crust
   yields the main thread, because the bridge that serves the document runs on that
   same thread, which is why it is measured after the hold rather than after
   `loadIssued`.

2. **Space placement: 78.8 ms, real synchronous work, but harness-only.** The fixture
   asks for `space: "own"` so its window lands on a Space no display shows;
   `placeProbeWindow` then reads every display and moves the window, 76.4 ms, with
   2.4 ms loading SkyLight. A normal launch pays only those 2.4 ms, since
   `placeProbeWindow`'s default argument builds `nativePorts()` before the
   `testingSpace()` check returns false. This cost belongs to the probe, not to an app.

3. **The tray status item: 53.2 ms, real work, unconditional.** Almost the whole core
   map is `createTrayPlugin(statusBar.createStatusBar())`, one `NSStatusBar` item
   built during plugin build for every darwin app, whether or not it ever uses tray.

Close behind, and all real work: native window and webview construction 46.7 ms,
`platform.start()` 28.4 ms, the runtime module import 28.0 ms (the barrel is about 17
of it), content world and load 25.5 ms, and the first pump pass 19.1 ms servicing the
Cocoa events the window just queued.

## Where the 120 ms over the platform arm goes

The app-only additions measured here are the plugin build at 85.5 ms and the runtime
module graph at 28.0 ms, about 114 ms together, which is the observed 121.8 ms
(`appOverheadP50` 204.7 minus `overheadP50` 82.9) within contamination. The plugin
build is the dominant one, and the tray item is 53 ms of it. The crash guard, the
suspect named first, is only 3.8 ms for spawn plus arm. Config load is 0.7 ms.

## What this does not say

No behaviour was changed in this lane, and no optimisation is claimed. The webview
wait and the tray item are the two ends worth attacking next, but that is a separate
decision. The 10 ms objective remains unmet on this machine by roughly 200 ms.
