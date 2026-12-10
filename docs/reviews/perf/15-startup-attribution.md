# Startup attribution on the corrected budget fixture

Measured 2026-12-09 in the worktree `~/dev/worktrees/crust/startup-attr2`, branch
`perf/startup-attr2`, on `origin/perf/startup-valid` merged with
`origin/fix/startup-budget-fixture` (`96444756`). The default fixture arm is a plain app:
window on the current Space, never activated, no harness hold, `testing.activation: "none"`.

The earlier attribution (`13-startup-navfirst.md`) was taken on the Space-inclusive arm
with the hold, so it could not explain the corrected budget. This redoes it on the
corrected fixture.

## Method

Temporary env-gated marks (`CRUST_STARTUP_MARKS=1`) in the runtime, the darwin platform,
the bridge and the arm driver, recording epoch milliseconds into the arm's own sample
JSON. Nothing is compiled in when the variable is unset, and every mark was removed
before the commit that carries this file.

Each arm ran in its own process. The app arm is
`bun scripts/perf/startup-app.ts measure`, the bare arms `bun scripts/perf/startup-bare.ts
measure --arm bare-inline|bare-http`. Five runs per arm, and the 1-minute load was read
before every run. p50 is nearest rank over the five.

Loads, in run order:

- app arm: 1.61, 1.61, 1.61, 1.80, 1.80 (none contaminated)
- bare-inline: 1.18, 1.18, 1.18, 1.18, 1.57
- bare-http: 1.79, 1.79, 1.79, 1.79, 1.79

Totals to first frame, p50: app 432.9 ms (samples 399, 435, 433, 420, 447),
bare-inline 295.9, bare-http 299.1. The 106.58 budget figure is the paired per-round
median, which cancels drift my unpaired p50s do not, so read it as the official number and
these as its stage breakdown.

The budget arm itself, run once on this branch while the load was under 2
(`bun scripts/perf/startup-budget.ts --runs 5`, start load 1.18, reported 1.9):

```
{"bareP50":316.62,"platformP50":364.15,"appP50":435.72,"overheadP50":44.79,
 "overheadP95":61.63,"appOverheadP50":121.87,"appOverheadP95":451.53,"runs":5,"load":1.9}
```

Its app p50 (435.72) and bare p50 (316.62) agree with the stage runs above. At five runs a
p95 is the maximum, so the p95s are one outlier each and are not comparable to the
eleven-run 135.13.


## Stage table, app arm

Stages in launch order, p50 in ms. "Shared" means the bare AppKit/WebKit probe pays the
same shape; "harness" is the driver both arms run.

| Stage | p50 | Class |
|---|---:|---|
| process start to first line (driver imports) | 4.6 | harness |
| conditions snapshot | 18.0 | harness |
| import the runtime module graph | 20.6 | crust |
| config load and validate | 1.0 | crust |
| single-instance claim | 0.5 | crust |
| darwin platform import and build | 2.5 | crust |
| index read, platform attach | 0.5 | crust |
| entry module (fixture main, crust barrel) | 0.4 | crust |
| bridge bind and serve | 2.0 | crust |
| shim compile and load | 21.5 | crust |
| NSApplicationLoad + sharedApplication | 36.8 | shared |
| policy, run-loop mode, dock icon, launch report | 1.0 | crust |
| deep link install | 2.0 | crust |
| NSWindow alloc | 29.0 | shared |
| WKWebView alloc and media capture | 37.3 | shared |
| content view, constraints, title, collection behaviour | 2.0 | shared |
| content-world bridge install | 0.0 | shared |
| loadRequest issue | 24.0 | shared |
| finishLaunching | 12.7 | crust |
| menu install | 2.0 | crust |
| orderFront and activation | 14.7 | shared |
| window tracking | 1.0 | crust |
| deferred plugin mounts | 11.0 | crust |
| ready emit | 0.0 | crust |
| first pump tick | 23.3 | crust schedules, AppKit work |
| wait for the document request | 127.0 | WebKit web process |
| build and serve the document | 0.0 | crust |
| page parse and first script | 23.6 | shared |
| load event | 1.0 | shared |
| first frame after load | 12.4 | shared |

The shared rows add up to about 181 ms of the 432.9, and the crust rows to about 80 ms
without the pump tick or the document wait. So the arm's own work, the pump aside, is
close to the 106.58 the budget reports as overhead: the overhead is crust's serial work,
not a hidden platform cost.

## Bare reference, same machine

| Arm | Total p50 | Compile | AppKit + window + webview + orderFront | loadRequest | Page to first frame |
|---|---:|---:|---:|---:|---:|
| bare-inline | 295.9 | 11.3 | 85.3 | 22.0 | 150.0 |
| bare-http | 299.1 | 11.5 | 87.7 | 24.0 | 148.3 |

Bare starts AppKit, builds the window and webview, and orders the window front inside that
85 to 88 ms, so the app's 36.8 + 29.0 + 37.3 + 14.7 for the same work is the floor, not a
crust regression. Bare never calls `finishLaunching` and installs no menu, which is why
those stay crust's.

## The three largest crust-owned items

1. **Shim compile and load, 21.5 ms** (`src/platform/darwin/shim-ffi.ts:34`, reached from
   `src/platform/darwin/shim-instance.ts:153`). No `dist/native` in a checkout, so TinyCC
   compiles the shim and links AppKit, Foundation, WebKit and CoreFoundation on every
   launch. A built app `dlopen`s the shipped dylib instead.
2. **Runtime module graph import, 20.6 ms** (`scripts/perf/startup-app.ts:63` importing
   `src/runtime.ts`; the barrels `src/plugins/index.ts`, `src/config/index.ts` and
   `src/bridge/server.ts` are what evaluates).
3. **finishLaunching and menu install, 14.7 ms** (`src/platform/darwin/appkit.ts:48` and
   `src/platform/darwin/appkit.ts:52`). Next after these: the deferred mounts, 11.0 ms
   (`src/runtime-plugins.ts:148`).

The first pump tick is 23.3 ms and bigger than any of them, but it is AppKit's run-loop
work that the bare arm pumps too, and `14-startup-yield.md` already measured starting the
pump earlier as no first-frame change, so it is not a saving to chase.

## What to attack next

**The shim compile.** It is the largest crust-owned item, it is entirely crust's with no
floor share, and it sits on the serial critical path before any WebKit work exists, so
nothing overlaps it. It is also fully removable: the shipped-dylib path is already the
first candidate, so materialising `dist/native/libcrust-shim-darwin-arm64.dylib` once (or
caching by source hash) replaces the compile with a `dlopen`.

Expected saving if it is removed entirely: 21.5 ms p50 on the app arm, which takes
`appOverheadP50` from 106.58 to about 85. A `dlopen` is not free, so that is the ceiling,
not the forecast.

`finishLaunching` is not a candidate: a real app needs it, and only the bare probe skips
it. The 20.6 ms import would need the module graph to shrink, a bigger change for a
smaller, less certain cut.

## What was removed before committing

Every temporary mark, and the module that recorded them:
`src/startup-marks.ts` (deleted), and the marks in `src/runtime.ts`, `src/app.ts`,
`src/runtime-plugins.ts`, `src/index.ts`, `src/plugins/index.ts`, `src/config/index.ts`,
`src/bridge/server.ts`, `src/bridge/server/assets.ts`,
`src/platform/darwin/{platform,appkit,window-create,pump,index}.ts`,
`scripts/perf/startup-app.ts` and `scripts/perf/fixtures/startup-app/main.ts`.
The tree after the commit differs from the fixture branch only by this file and the five
app samples, the five bare-inline samples and the five bare-http samples beside it in
`docs/reviews/perf/startup/`.

## Gate

- `bun check`: PASS, no type errors.
- `bun run check:lines`: PASS.
- Targeted tests: see the commit message; the owner was at the machine, so no full suite,
  no e2e and no activating test was run.
