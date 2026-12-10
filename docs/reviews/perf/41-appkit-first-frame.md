# Lane A: bare AppKit window first frame

Question: crust's recorded floor is 536-568 ms from process start to a painted first frame for a
bare AppKit window plus a stock `WKWebView` (`10-startup-bare.md`). That floor stacks as 112 ms
`NSApplication` + window + webview, 243 ms `loadHTMLString` and 172 ms parse to the page's own rAF.
None of it had been measured without the webview, so nobody could say which half is AppKit. This
lane measures the window alone: an offscreen `NSWindow`, and one display pass, no webview, no page.

## Probe

`scripts/perf/gpu/appkit/` holds one Swift file, one build script and a three-file runner.

- `appkit-first-frame.swift`, compiled `swiftc -O` to `build/appkit-ff`. No Xcode project.
- Offscreen, never activated: `NSApplication.shared`, `setActivationPolicy(.prohibited)`, a
  `.borderless` 900x600 `NSWindow` at `(-12000, -12000)`, `orderBack(nil)`. No
  `makeKeyAndOrderFront`, no `activate`, no `open -a`, no `osascript`, no OS screenshot.
- The child stamps `clock_gettime_nsec_np(CLOCK_UPTIME_RAW)` on stdout: `MAIN_NS` as the first
  statement of `main`, `POLICY_NS` after the activation policy, `ORDER_NS` after `orderBack`,
  `FRAME_NS` when the mode's work is done, and `CPU_NS` from `getrusage(RUSAGE_SELF)`.
- Modes, interleaved every round:
  - `--window-only`: app connect, activation policy, window init, `orderBack`. No draw.
  - `--draw`: an `NSView` subclass filling one solid colour, `window.display()`.
  - `--draw-layer`: `wantsLayer` plus a layer background, `CATransaction.flush()` and one
    `CFRunLoopRunInMode` pass, the path that reaches the render server.
- Offscreen paint is proven, never assumed: `bitmapImageRepForCachingDisplay` plus
  `cacheDisplay(in:to:)`, then one pixel. `PAINTED 1` means not white.
- The runner reads the same clock through `libSystem`, so `exec to main` shares one time base with
  the child. It also prints `isVisible` and `occlusionState.visible` per window: visible 1 with
  occlusion-visible 0 is a window that exists offscreen and is on nobody's display.

## Numbers

One pass, 24 rounds, 3 spawns per round across the three modes, one-minute load p50 10.02
(max 10.41), `ps` head `battle_draw` at 656% CPU. Every round is above the 2.0 gate, so every row
is labelled contaminated, and no clean row exists on this host today.

| Mode | n | exec to main p50 / p95 | main to frame p50 / p95 | exec to frame p50 / p95 |
|---|---:|---:|---:|---:|
| `window-only` | 24 | 11.1 / 12.4 | 121.6 / 159.1 | 131.4 / 171.1 |
| `draw` | 24 | 11.7 / 13.4 | 129.8 / 177.2 | 142.6 / 190.2 |
| `draw-layer` | 24 | 11.5 / 18.3 | 131.6 / 178.7 | 144.6 / 191.1 |

Where `main to frame` goes, p50 / p95 ms:

| Mode | app connect | window create + order | display pass |
|---|---:|---:|---:|
| `window-only` | 89.0 / 114.8 | 33.8 / 44.4 | 0 / 0 |
| `draw` | 88.2 / 125.3 | 35.2 / 49.8 | 4.5 / 15.3 |
| `draw-layer` | 89.1 / 135.8 | 32.9 / 46.4 | 10.0 / 16.8 |

Wall against CPU for the same span, p50 ms. CPU is the load-robust column, because contention adds
waiting rather than instructions:

| Mode | CPU | wall | waiting |
|---|---:|---:|---:|
| `window-only` | 73.0 | 131.4 | 58.4 |
| `draw` | 74.2 | 142.6 | 68.4 |
| `draw-layer` | 79.0 | 144.6 | 65.6 |

Passes on the same host, so the numbers are not a single reading:

| Pass | rounds | load p50 | `window-only` p50 | `draw` p50 | `draw-layer` p50 |
|---|---:|---:|---:|---:|---:|
| A | 20 | 11.56 | 137.4 | 140.2 | 144.0 |
| B | 24 | 10.02 | 131.4 | 142.6 | 144.6 |
| C | 20 | 10.21 | 139.5 | 146.7 | 151.1 |
| D | 20 | 8.91 | 125.0 | 126.6 | 130.8 |
| E | 3 | 7.37 | 99.7 | 99.6 | 114.9 |

A further 6-round pass at load 13.1 gave 124.2 / 135.0 / 136.6, so the ordering has noise of about
10 ms. The `draw` p50 tracks host load: 146.7 at 10.2, 142.6 at 10.0, 140.2 at 11.6, 126.6 at 8.9,
99.6 at 7.4. CPU over the same passes moves far less (50.1-83.2 ms), which is why the CPU column,
not the wall column, is the one to quote on a loaded host. Samples for passes B, C and D are kept at
`scripts/perf/gpu/appkit/build/run-a-load10.json`, `run-b.json` and `run-c-load9.json`; every later
run overwrites `build/last-run.json`.

## What could not be measured

- **Absolute uncontended cost.** This host ran at load 8.5-16.1 for the whole lane, `battle_draw`
  at 656% CPU and WindowServer at 19-22%. The 58-70 ms gap between wall and CPU in every mode is
  contention, not AppKit work, so 131-145 ms is an **upper bound** and the uncontended floor is
  lower by an amount this host cannot supply. The brief's own instruction stands: report the
  contaminated numbers rather than invent a correction.
- **Presentation to a real display.** An offscreen window is never composited, so the 4.5 ms
  `display()` and 10.0 ms layer-commit rows are the CPU draw and the render-server commit, not a
  frame reaching a display. That is the honest limit of a probe that must not take the screen.
- Nothing failed to paint: 48/48 drawing runs reported `PAINTED 1` with a stable non-white pixel
  (94,136,227, which drifts with the display's device colour space, so only non-white is asserted).

## Reading against the 536-568 ms floor

The window is not the floor. AppKit connect plus window creation plus one full display pass of a
900x600 fill costs 99-146 ms of wall on this host across load 7.4-11.6, of which 50-83 ms is CPU and
only 4.5-10 ms is the display pass itself. That is 19-27% of 536 ms, so the remaining ~390-437 ms in
the recorded floor is WebKit: `loadHTMLString` and the document's parse to its first rAF (243 + 172
ms in the same stack). The 112 ms "NSApplication + window + webview" row is therefore mostly AppKit
of exactly this shape, and the webview's own share of it is the smaller half. On a quiet host both
sides of that comparison shrink, so the ratio, not the milliseconds, is the transferable result.

## Reproduce

```
cd ~/dev/crust && scripts/perf/gpu/appkit/build.sh --run
```

which is `swiftc -O` into `scripts/perf/gpu/appkit/build/appkit-ff` followed by
`bun scripts/perf/gpu/appkit/runner.ts --rounds 20`. `--rounds 6` for a shorter pass. That exact
command produced pass D above (125.0 / 126.6 / 130.8 at load 8.9). Take the load reading in the
header seriously: the p50 tracks it, while the shape (connect dominant, display pass single-digit,
CPU roughly half of wall) does not change.

Every file in this lane is under the 200-line cap (`runner.ts` 167, `stamps.ts` 81, `report.ts` 72,
`load.ts` 55, the Swift file 109). `bun run check:lines` is red repo-wide on
`examples/perf-probe/public/frame.js` at 240 lines, which belongs to another lane.
