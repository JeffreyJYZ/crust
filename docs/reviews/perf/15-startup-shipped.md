# Startup, the dev path against the shipped binary

Measured 2026-12-09 in the worktree `~/dev/worktrees/crust/startup-shipped`, branch `perf/startup-shipped`, on `origin/main` (`152a8f2`), with `scripts/perf/startup-shipped.ts`. Raw pairs are in `docs/reviews/perf/startup-shipped.json`.

**Verdict: the shipped binary is faster. The paired p50 delta is -86.4 ms to first frame (dev 442.3 ms, shipped 358.6 ms p50, n=12 pairs, 11 of 12 pairs shipped-faster). A second 12-pair run on the same tree gave -79.6 ms with the same 11/12. Every reading is contaminated (one-minute load 2.53 to 3.29, and 3.83 to 5.29 in the first run, against the 2.0 limit), so the paired difference and its consistent sign are the evidence, not the absolute totals.**

## Method

- Arm A is the budget's dev path as it runs today: `bun scripts/perf/startup-app.ts measure --label <label>`, one process, the fixture at `scripts/perf/fixtures/startup-app`, the same page.
- Arm B is the same fixture built by the repo's own build path, `bun src/cli/index.ts build --dir scripts/perf/fixtures/startup-app`, and its bundle executable run directly: `dist/Startup app arm.app/Contents/MacOS/crust-app`. Never `open`, no LaunchServices, no activation. `app.activate` is `never`, `testing.activation` is `none`, and the window is only ordered with `orderFrontRegardless`. A smoke run left the frontmost app unchanged.
- The build used the checkout's own native shim (`bun run build:native`, placed as the developer override), so the shipped arm dlopens a complete dylib from `Contents/Frameworks` while the dev arm, like a fresh checkout, has none and compiles with TinyCC.
- The fixture entry, `scripts/perf/fixtures/startup-app/main.ts`, is the one file both arms run. Under `CRUST_STARTUP_OUT` it writes the sample itself after the first frame and exits, computing `processStart` from `process.uptime()` so it is backdated to process start exactly like the driver's mark. `totalMs` is `firstRafAt - processStart`. With the variable unset it behaves exactly as before.
- 12 pairs. Both arms of a pair run back to back, and the order alternates every round (dev first on even rounds, shipped first on odd), so drift lands on both arms and cancels in the per-pair difference. Load is read before every run.

## The numbers

| n=12, p50 | dev A | shipped B | paired delta |
|---|---:|---:|---:|
| first frame, ms | 442.3 | 358.6 | **-86.4** (min -120.6, max +17.1) |

Pair deltas, shipped minus dev, in order: +17.1, -90.0, -9.7, -107.2, -30.6, -86.4, -65.3, -97.6, -22.0, -96.9, -34.8, -120.6.

## Stage split, medians over the pairs

| stage, ms | dev A | shipped B |
|---|---:|---:|
| process start -> entry | 57.7 | 24.6 |
| process start -> entry first line | n/a | 24.6 |
| driver first line -> conditions snapshot | 21.0 | n/a |
| conditions done -> runtime imported | 27.0 | n/a |
| runtime imported -> entry | 5.0 | n/a |
| entry -> ready | 193.0 | 166.0 |
| ready -> run returned | 23.0 | 20.0 |
| run returned -> report | 170.0 | 155.0 |
| first rAF -> report | 7.0 | 8.0 |
| process start -> first rAF | 442.3 | 358.6 |

The dev shim route was `compiled` (TinyCC) at 21.9 ms p50. The shipped shim was dlopened from the bundle.

## Where the difference comes from

- **Module import.** Dev spends 27.0 ms importing the runtime module graph before the entry runs, and that row does not exist in a shipped app. The whole shipped path from process start to its entry is 24.6 ms, less than the dev import alone, because the bundle is embedded bytecode and nothing is transpiled at launch.
- **Harness only.** The conditions snapshot costs 21.0 ms in dev and is measuring tooling, not the app. A real dev app would not pay it either, so about 21 of the 86 ms is the harness.
- **Native shim.** Dev compiles the shim in-process with TinyCC (21.9 ms p50 here); the shipped app dlopens the dylib in its bundle. That sits inside the entry to ready row.
- **Page load.** Run returned to report is 15 ms longer in dev, which is a page served from disk with the shim injected against the embedded asset table.
- **The rest of entry to ready** (+27 ms) is the remainder of `app.run()`: bridge, window and WebKit bring-up, with the shim and the testing adapter on the dev side.

## Is it inside the noise

The direction is not noise: 22 of 24 pairs across two runs agree, and the p50 delta (-86.4 ms) is more than twice the same-arm consecutive-run spread (28.3 ms dev, 38.6 ms shipped). Any single pair can still be wrong, though: one pair read +17.1 ms, the shipped arm itself swings about 40 ms between runs because WebKit's helper processes start under the load, and absolute totals move by tens of milliseconds with it. That is why every number here carries the contaminated label and the verdict rests on the paired deltas.

## Reproduce

```
cd ~/dev/worktrees/crust/startup-shipped
bun install
bun run build:native
mkdir -p scripts/perf/fixtures/startup-app/dist/native
cp dist/native/libcrust-shim-darwin-arm64.dylib scripts/perf/fixtures/startup-app/dist/native/
bun src/cli/index.ts build --dir scripts/perf/fixtures/startup-app
rm -rf scripts/perf/fixtures/startup-app/dist/native dist/native
bun scripts/perf/startup-shipped.ts --pairs 12
```

The two removals matter: with a shim left in either lookup path, the dev arm would dlopen it too and stop representing a fresh checkout.

## Gates

| Command | Result |
|---|---|
| `bun check` | PASS, no type errors in 1,772 files (160.58 ms) |
| `bun run check:lines` | PASS, no file exceeds 200 lines under src, scripts, examples, site, templates |
| `bun test src/packaging` | PASS, 176 pass, 0 fail, 468 expect() calls, 34 files (3.87 s) |

## The harness rows are now on both arms

The stage table above showed `driver first line -> conditions snapshot` and `conditions -> runtime imported` only on the dev arm, so part of the -86.4 ms was an instrument the shipped arm never paid. The fixture entry now takes the same conditions snapshot at its first line (`scripts/perf/fixtures/startup-app/main.ts`), `startup-app.ts` records `afterSnapshotMs` beside `totalMs`, and `startup-shipped.ts` prints the paired delta on both origins. The stage table gains `conditions done -> first rAF`, the post-snapshot total of each arm.

The snapshot sits at the earliest point each arm's own code runs: the dev driver's first line, the shipped entry's first line. A compiled app's wrapper and runtime init have already run by the time the entry starts, so the two snapshots are the same call at the same relative point but not the same process stage. What is symmetric is the row removed from each arm.

Re-run 2026-12-09 in `~/dev/worktrees/crust/budget-shipped`, `bun scripts/perf/startup-shipped.ts --pairs 12`, n=12, max load 2.84 (contaminated, as the first run was). Raw pairs are in `docs/reviews/perf/startup-shipped-after-snapshot.json`:

| n=12, p50 | value |
|---|---:|
| dev first frame | 403.5 ms |
| shipped first frame | 369.6 ms |
| paired delta from process start | **-39.2 ms** (min -70.9, max 47.1, shipped faster 7/12) |
| paired delta after the snapshot | **-60.0 ms** (min -91.0, max 24.0, shipped faster 9/12) |
| snapshot cost | 20.0 ms dev, 22.0 ms shipped |

The correction is small per pair: the snapshot difference (shipped minus dev) runs 0 to 5 ms with a p50 of 2 ms, now that both arms pay the same call. The reported p50 still moves from -39.2 to -60.0 because the pairs reorder around the median, so read the two origins together rather than as a 21 ms harness win. The -86.4 does not reproduce today for a separate reason: the dev arm now dlopens the prebuilt shim from `dist/native` (4.1 ms) where the original run TinyCC-compiled it (21.9 ms), which makes dev faster by roughly the shim difference. That says nothing against the original direction, only that part of its size was instrument and part was the shim route.

One reader caveat: anchoring at the snapshot also drops pre-snapshot stages, and those differ by arm (the shipped runtime init happens before its snapshot, the dev runtime import after it). The pure harness delta is the snapshot duration itself, 20.0 against 22.0 ms.

## The budget measures this arm now

The startup budget's app arm used to launch the dev-mode entry, `bun scripts/perf/startup-app.ts measure`, so the number it quoted described a path no user starts. `scripts/perf/startup-budget.ts` now:

- Builds the fixture with the repo's own build path, `bun src/cli/index.ts build --dir scripts/perf/fixtures/startup-app`, once before any sample. The checkout's prebuilt shim is copied to the fixture's `dist/native` for that build only (removed afterwards), so the bundle carries the same library the platform arm loads instead of a stale cache entry. The build cost is never inside a sample.
- Launches `dist/Startup app arm.app/Contents/MacOS/crust-app` directly, with `CRUST_STARTUP_OUT` and `CRUST_STARTUP_LABEL` set so the fixture entry writes the sample. It never uses `open` or LaunchServices, and the fixture config keeps the app non-activating (`app.activate: "never"`, `testing.activation: "none"`).
- Pairs against `bare-launch`, the default floor (an app that has finished launching under a main menu); `--floor bare-inline` still selects the legacy floor.
- Keeps every existing JSON key and the exit codes (0 within budget, 1 over budget or a hard failure, 2 refused).

New keys in the summary: `appPath` (the exact binary measured), `floor`, `shim` (the route each crust arm loaded), and `appAfterSnapshotP50`/`appAfterSnapshotOverheadP50`/`appAfterSnapshotOverheadP95` (the app arm's p50 and paired overhead from after its conditions snapshot). The verdict stays on the process-start origin; the after-snapshot keys are a diagnostic lower bound, because that origin also drops stages that differ by arm.

A build that cannot run refuses the run by name instead of falling back to the dev entry:

```
startup-budget: REFUSED app build failed, crust build exited 1: crust build: no backend entry in .../scripts/perf/fixtures/startup-app, expected src/main.ts or main.ts
```

Measured 2026-12-09 in `~/dev/worktrees/crust/budget-shipped` with `bun scripts/perf/startup-budget.ts --runs 11`, 11 runs per arm, floor `bare-launch`, recorded load 3.62 (the start reading passed the 2.0 gate, the end reading is sibling lanes, so the absolute numbers are noisy):

| key | value |
|---|---:|
| bareP50 | 401.98 |
| platformP50 | 365.21 |
| appP50 | 410.20 |
| overheadP50 | 7.84 |
| overheadP95 | 53.30 |
| appOverheadP50 | 37.31 |
| appOverheadP95 | 117.06 |
| appAfterSnapshotP50 | 364 |
| appAfterSnapshotOverheadP50 | 20 |
| appAfterSnapshotOverheadP95 | 100 |

The run exits 1 because both crust arms' p95 exceed the 10 ms budget. The shim routes were `bundle` for the app and `dist` for the platform arm, and `appPath` named `dist/Startup app arm.app/Contents/MacOS/crust-app`. That verdict is unchanged by this work; what changed is that the app number now belongs to the binary a user starts.
