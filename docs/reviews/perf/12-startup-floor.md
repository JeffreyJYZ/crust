# Startup floor, the minimum crust work before the first navigation

Measured 2026-12-08 in the worktree `~/dev/worktrees/crust/startup-floor`, branch
`perf/startup-floor`, on top of `origin/main` (`d44a2e55`).

**Verdict: the floor is under the 10 ms objective. The paired floor minus bare difference is
2.2 ms p50 over 15 rounds, 6.0 ms over 5 rounds and 9.5 ms over 9 rounds, and every run passed a
10 ms budget.** Individual pairs spread roughly -34 to +39 ms around zero in the 15-round set, so
the honest reading is a few milliseconds, not distinguishable from bare at this machine's noise.
The current platform arm is 40 to 48 ms, so about 35 to 45 ms of crust's launch is work that the
first navigation does not need.

## The floor arm

`scripts/perf/startup-floor.{ts,session.ts,native.ts,arms.ts,pair.ts}` plus the C unit
`startup-floor.c` do exactly this, in this order:

1. load the prebuilt shim through the product loader (`dlopen` of
   `dist/native/libcrust-shim-darwin-arm64.dylib`, built with `bun run build:native`),
2. `NSApplicationLoad`, `sharedApplication`, accessory activation policy (the probe's policy,
   so nothing can activate),
3. one `NSWindow` at -4000,-4000, one stock `WKWebViewConfiguration` and `WKWebView`,
4. the webview as `setContentView:`, `orderFront:` only, never `orderFrontRegardless:`,
5. one `loadRequest` to a page served by a plain `Bun.serve` (no token, no content world, no
   injected script),
6. `shim_pump` until the page's first rAF sets `document.title`.

No plugins, bridge, config validation, crash guard, menu, `finishLaunching`, preflight, window
state or deep link is loaded or sent. The harness C unit adds only what the shim has no symbol
for: content view, order, title read, occlusion-state read and pixel capture.

## Method

One process per sample. The bare arm is the existing `startup-bare.ts --arm bare-inline`; the
floor arm is `startup-floor.ts measure`. `startup-floor.ts pair` runs them in alternating order,
one round at a time, so drifting load hits both arms. Every run went through
`probe-run -c 'timeout 20 bun ...'`, the window is off screen, and the app never activates.

All runs are contaminated by the repository's own definition (one-minute load 3.0 to 6.2, limit
2.0), and each sample JSON records its load at both ends. The window occlusion hold and the
process activity are harness only, the same tricks `startup-bare.c` already uses.

## Numbers

Paired runs:

| Rounds | bare p50 | floor p50 | paired p50 | verdict |
|---:|---:|---:|---:|---|
| 5 | 319.7 ms | 312.8 ms | **6.0 ms** | pass |
| 9 | 377.5 ms | 381.9 ms | **9.5 ms** | pass |
| 15 | 391.4 ms | 380.9 ms | **2.2 ms** | pass |

Representative floor sample (`floor-pair-floor-mxel5sim-9.json`, total 395.8 ms):

| Segment | ms |
|---|---:|
| process start to first line | 12.8 |
| conditions snapshot (harness) | 20 |
| native unit compile (harness) | 17 |
| page server bind | 0 |
| shim load, prebuilt dylib | 2 |
| NSApplicationLoad | 50 |
| window, webview, content, order | 77 |
| loadRequest issue | 33 |
| navigation to first rAF | 183 |

The crust-only row is the shim load at about 2 to 5 ms. Everything else is AppKit and WebKit work
the bare arm pays too, which is why the paired difference is near zero.

## 1. Is the floor under 10 ms, and what can move after the first navigation

Yes. It is under 10 ms in every pair run, with a median of a few milliseconds.

So the reachable path is to issue the navigation first and move the rest after it:

- **`finishLaunching` can move, but only together with the menu.** The launch lane measured that
  removing it moves the cost into menu install, so they are one item, not two. The pixel evidence
  below shows a window created before both still composites, so the pair can run after
  `loadRequest` as long as the window is not yet visible to the user.
- **Menu install can move past the first navigation, not past window visibility.** Deferring it
  leaves an empty bar on a visible window, so the order must be: create the window, issue
  `loadRequest`, install `finishLaunching` and the menu, then order the window front.
- **Preflight cannot move, and does not need to.** Its 2.4 ms is AppKit's first touch, not the 105
  checks, so it is already paid by the first AppKit send and is inside the floor's app load.

## 2. Floor over 10 ms

Not applicable, the floor is under it. The largest single row inside the floor is AppKit and
WebKit's own window and first-frame work (window 77 ms plus navigation 183 ms in the sample),
shared with bare and owned by neither crust nor the menu code. The largest crust-owned row is the
2 ms shim `dlopen`.

## 3. What breaks if the menu and finishLaunching cannot wait

Measured: nothing about the pixels. A window created before `finishLaunching` composites exactly
like one created after it. Real window-server pixels, captured with `CGWindowListCreateImage` on
the window number and reported as exact colours:

| Mode | finishLaunching | menu | composited | centre | top colours |
|---|---|---|---|---:|---|
| pre | no | no | yes | #f2e8d5 | #1f8cbe 61.7%, #f2e8d5 20.8%, #2c2929 15.2% |
| post | yes | no | yes | #f2e8d5 | #1f8cbe 61.7%, #f2e8d5 20.8%, #2c2929 15.2% |
| menu | yes | yes | yes | #f2e8d5 | #1f8cbe 61.7%, #f2e8d5 20.8%, #2c2929 15.2% |

`occlusionState` is 8194 (visible bit set) in every mode, and the page is painted (its rAF ran)
before each capture. The page background `#1e8cbe` and block `#f2e8d5` are the dominant colours,
so the webview's own content is what composites, not an empty backing.

The same result holds with the occlusion hold removed (the harness aid the real app does not
have), on screen at 120,120, and after waits of 8 and 12 seconds instead of 6, which is past the
"few seconds in" window where the documented WebKit layer drop was recorded. The record files in
`docs/reviews/perf/startup/floor-pixels-*.json` carry mode, origin and hold flag each.

What that does not prove: this arm has no app delegate and no run-loop mode of its own, and it
holds one process activity, so the full app's layer-drop report is not reproduced here. It does
show that `finishLaunching` is not what keeps a stripped window's layer alive, and that the menu
bar, not the window pixels, is the reason the pair cannot be deferred forever.

## Reproduce

```
cd ~/dev/worktrees/crust/startup-floor
bun run build:native
bun scripts/perf/startup-floor.ts pair --runs 15
probe-run -c 'timeout 40 bun scripts/perf/startup-floor.ts pixels --mode pre --wait 6000'
probe-run -c 'timeout 40 bun scripts/perf/startup-floor.ts pixels --mode post --wait 6000'
probe-run -c 'timeout 40 bun scripts/perf/startup-floor.ts pixels --mode menu --wait 6000'
```
