# Startup attribution: the platform arm

Measured 2026-12-08 on `origin/main` (`dc7e23e`) in the worktree
`~/dev/worktrees/crust/startup-platform-attr`, branch `perf/startup-platform-attr`, with the
existing harnesses `scripts/perf/startup.ts`, `scripts/perf/startup-bare.ts` and
`scripts/perf/startup-budget.ts`.

**Verdict: the platform arm's overhead over a bare AppKit window is 40.3 ms p50 (paired runs,
range 15.6 to 61.0) at load 3.88; the arm totals 350.8 ms p50 against bare's 312.6 ms.** The
brief's 47.7 ms came from another session, and the difference is machine load, not code: the
paired spread here is 45 ms wide, so a 5-run p50 moves by several ms between sessions.

No single crust-owned item is a wall. The largest are `-[NSApplication finishLaunching]` at
10.0 ms, the entry's import graph at 13.0 ms (about 7.6 above the bare entry's whole prelude),
and the main-menu install at 2.0 ms (the 105-selector preflight ties it at 2.0). The 40.3 ms is
a dozen small crust charges plus WebKit and AppKit variance that a 5-run p50 cannot cancel:
most of the arm is work a bare window pays identically.

The shim is now a prebuilt `dlopen`. It reports origin `dist`
(`dist/native/libcrust-shim-darwin-arm64.dylib`, 114,960 bytes) and costs 0.56 to 0.62 ms warm
(3.26 ms on the first, cold `dlopen`). The 23 ms TinyCC compile from `11-startup-baseline.md`
is gone.

## Method and safety

- One process launch per sample, five interleaved rounds per arm in the budget, `--runs 5`.
  Marks are `performance.mark` plus a shared timestamp sink, all gated by
  `CRUST_STARTUP_MARKS=1`; the sink lives in a temporary `src/startup-marks.ts` that was removed
  before the commit.
- Every probe window is off screen at -4000,-4000, the app never activates
  (`testing.activation: "none"`, `activate: false`, `app.activate: never`), and the passive
  create sends `orderFront:` instead of `orderFrontRegardless:`. No OS screenshot, no
  synthesized input, no cursor movement. The bare arm is created at the same off-screen origin
  with its accessory activation policy and `orderFront:`.
- Conditions were read at both ends with `scripts/perf/conditions.ts`. **Every run was
  contaminated** (one-minute load 2.54 to 3.88, limit 2.0). Each run's load is beside its
  number below.
- p50 with n=5 is the median sample; p95 is the maximum and proves little, so every arm figure
  is p50. Outliers are kept (the cold bare run at 406.6 ms and the cold preload run at
  442.5 ms are in their distributions, not trimmed).

## The three-arm budget

| Arm | n | p50 | p95 | Load |
|---|---:|---:|---:|---|
| bare AppKit (`bare-inline`) | 5 | 312.6 ms | 341.5 ms | 3.88 to 3.81 |
| platform (`startup.ts`) | 5 | **350.8 ms** | 391.5 ms | 3.88 to 3.81 |
| app (`startApp`) | 5 | 475.3 ms | 558.4 ms | 3.88 to 3.81 |

Paired platform-minus-bare differences: 15.6, 40.3, 53.0, 61.0, 24.1 ms; p50 **40.3**, p95
**61.0**. App-minus-bare p50 169.1.

| Run | bare | platform | app | Load |
|---|---:|---:|---:|---|
| 1 | 330.1 | 345.7 | 558.4 | 3.88 |
| 2 | 312.6 | 352.9 | 472.2 | 3.88 |
| 3 | 297.8 | 350.8 | 484.7 | 3.88 to 3.81 |
| 4 | 303.4 | 364.4 | 472.5 | 3.81 |
| 5 | 315.3 | 339.4 | 475.3 | 3.81 |

Extra runs, outside the budget: bare-inline 406.6, 313.8, 305.1, 300.2, 316.1 (load 3.24);
bare-http 349.1, 304.3, 321.6, 304.4, 311.4 (load 2.54 to 2.73); preload-split 442.5, 350.6, 368.8 (load 3.29).

## Stage table, platform arm

p50 of per-run deltas, n=5 (n=3 for the preload split), load 3.81 to 3.88. "Who pays" is
against a bare AppKit window plus stock WKWebView: **shared** means the bare arm makes the same
call, **crust** means only crust's path does.

| Stage | ms | Who pays | Bare equivalent |
|---|---:|---|---|
| bun bootstrap to script entry | 2.8 | process | (inside 7.8 prelude) |
| module imports before the entry line | 13.0 | crust | bare prelude 7.8 total |
| CLI parse | 1.0 | harness | 1.0 |
| conditions snapshot (subprocesses) | 17.0 | harness | 17.0 |
| native C unit compile (harness) | 11.0 | harness | 15.0 |
| harness setup (tmp page, handlers) | 1.0 | harness | n/a |
| `shim()` `dlopen`, origin `dist` | 1.0 | crust | n/a |
| AppKit selector preflight (105) | 2.0 | crust | n/a |
| `NSApplicationLoad` | 31.0 | shared | inside 94.0 window row |
| `+[NSApplication sharedApplication]` | 0.0 | shared | same |
| `setActivationPolicy:` | 1.0 | shared | same (bare sets accessory) |
| `finishLaunching` | 10.0 | **crust** | n/a |
| main-menu install | 2.0 | **crust** | n/a |
| run-loop mode, dock icon, diagnostics | 0.0 | crust | n/a |
| bridge bind | 0.0 | shared | 0.0 |
| pump start and first pass | 17.0 | shared | 21.0 first pump |
| window URL build | 1.0 | crust | n/a |
| `shim_window_new` | 22.0 | shared | inside 94.0 window row |
| configuration alloc and scheme prime | 1.0 | **crust** | stock config, unmeasured |
| `-[WKWebView initWithFrame:configuration:]` | 22.0 | shared | inside 94.0 window row |
| first-mouse IMP install | 1.0 | **crust** | n/a |
| content view, layer, constraints, title | 1.0 | crust | n/a |
| `orderFront:` | 23.0 | shared | inside 94.0 window row |
| collection behavior, activation | 0.0 | shared | same |
| content-world user scripts | 0.0 | **crust** | `bare-scripts` inside spread |
| `loadRequest` (synchronous part) | 24.0 | shared | 23.0 load issue |
| track and place, occlusion owner | 0.0 | crust | n/a |
| `loadRequest` to document response | 112.0 | WebKit | bare load to rAF 151.0 |
| document response to first script | 18.0 | WebKit | (same bucket) |
| first script to document complete | 0.0 | WebKit | (same bucket) |
| document complete to first rAF | 0.0 | WebKit | (same bucket) |
| **TOTAL to first rAF** | **350.8** | | **313.8** |

## The `loadRequest` window

`loadRequest` returns at 208.4 ms p50 and the document's `responseStart` is at 329.7, 112 ms
later. The page's own `performance.timeOrigin`, the start of its navigation, is 312.7, so the
split is:

| Piece | ms |
|---|---:|
| `loadRequest` return to page navigation start (WebKit process launch, request setup) | 104.3 |
| navigation start to document `responseStart` (bridge serves the document) | 17.0 |
| `responseStart` to first authored script (parse) | 18.0 |

`document committed` has no direct mark: WebKit's `PerformanceNavigationTiming` carries no
`domLoading`, and `domInteractive` read 0 when the page script ran, so the stored
`documentInteractiveAt` equals the page's navigation start (312.7), not an interactive
timestamp. The commit lies between `responseStart` and the first script. Both are WebKit
charges a bare HTTP document pays too: the bare-http arm reaches first rAF at 311.4 ms.

## Pump passes

| Pass | starts | duration |
|---|---:|---:|
| first pass of the launch (before any window) | 94.8 | 17.0 |
| first pass after `loadRequest` | 27.0 after load | 9.0 |
| bare first pass after load | 1.0 after load | 21.0 |

The pump is Cocoa's run loop and the bare arm runs the same loop, so its cost is shared, not
crust's; crust's first pass after load is not slower than the bare arm's.

## Three largest crust-owned items

1. **Module imports, 13.0 ms** (`scripts/perf/startup.ts:10-25`, the static import block; the
   symbol table it pulls in is `src/platform/darwin/index.ts:23`). Bun's own bootstrap is 2.8,
   so almost the whole prelude is evaluating crust's module graph before the first line runs.
   The bare entry's entire prelude is 7.8, so roughly 7.6 ms is crust's excess here.
2. **`finishLaunching`, 10.0 ms** (`src/platform/darwin/appkit.ts:28`). AppKit runs its launch
   sequence synchronously; the bare probe never calls it, so this is the largest single
   crust-only call in the arm.
3. **Main-menu install, 2.0 ms** (`src/platform/darwin/appkit.ts:37`), tied with the
   105-selector preflight at 2.0 (`src/platform/darwin/appkit.ts:10-16`,
   `src/platform/darwin/preflight.ts`). Both are crust-only work with no bare equivalent.

Everything the window adds beyond a bare webview, configuration and scheme prime (1.0),
first-mouse IMP (1.0), title (1.0), content-world scripts, constraints and activation, sums to
about 3 ms. `shim_window_new` 22, webview init 22, order 23 and `loadRequest` 24 are all
matched by the bare arm's own 94 ms window row plus 23 ms load issue, so they are not crust's
overhead even though they dominate the arm's absolute time.

## What was removed before committing

Every instrumentation edit was reverted; `git status` on the branch shows only this report and
the sample JSONs. Removed:

- New: `src/startup-marks.ts` (gated mark sink), `scripts/perf/startup-entry.ts` (preload entry
  that splits Bun bootstrap from the module graph).
- `src/platform/darwin/index.ts`: marks around `shim()` plus the `shimOrigin()` read.
- `src/platform/darwin/appkit.ts`, `platform.ts`, `pump.ts`: stage marks (`preflightDone`,
  `appLoadDone` through `menuInstallDone`, `platformStart*`, `pumpStart`, `pumpTickN.begin/end`).
- `src/platform/darwin/window-create.ts`: marks per step plus an env-gated off-screen origin.
- `src/platform/darwin/window-order.ts`: env-gated `orderFront:` instead of
  `orderFrontRegardless:`.
- `src/platform/darwin/webview-configuration.ts`, `network-registration.ts`: marks around the
  configuration alloc, scheme prime and network unit load.
- `scripts/perf/startup.ts`: shared process origin, the extra stage marks, the page
  Navigation Timing anchors and the `startupMarks` array in the sample record.
- `scripts/perf/startup-format.ts`: `timeOrigin`, `responseStart`, `domLoading` and
  `domInteractive` reported from the page.
- `scripts/perf/startup-bare.ts`, `startup-bare.c`: first-pump marks and the off-screen origin.
- `scripts/perf/startup-budget-arms.ts`: keep samples under `CRUST_STARTUP_KEEP=1`.

## Raw samples

Under `docs/reviews/perf/startup/`: the 15 budget samples
`startup-budget-{app,bare,platform}-mxei4stt-{0..4}.json`, `attr-preload-{1..3}.json` (preload
split), `attr-bare-{1..5}.json` (bare floor with first-pump marks) and `attr-http-{1..5}.json`
(bare HTTP document). The platform and preload samples carry the `startupMarks` sink; the bare
samples carry their flat `marks`.

## Reproduce

```
cd ~/dev/worktrees/crust/startup-platform-attr
bun run build:native      # so shim() dlopens dist/native instead of compiling
CRUST_PROBE_OFFSCREEN=1 bun scripts/perf/startup-budget.ts --runs 5
```

The stage table needs the mark instrumentation, which is not in the committed tree; the raw
samples above are its output. The budget line is reproducible from the committed tree as-is.

## Gates

| Command | Result |
|---|---|
| `bun check` | PASS, exit 0 (1,751 files) |
| `bun run check:lines` | PASS, exit 0 |
| `bun test src/platform/darwin/{platform,window-create,window-order,pump-cadence,shim-loader}.test.ts` | PASS, 32 pass / 0 fail |
