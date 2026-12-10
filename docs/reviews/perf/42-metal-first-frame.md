# GPU-native first-frame ceiling, the smallest real Metal pipeline

Measured 2026-12-10 on this Mac (Apple M4, macOS 27.2, Swift 6.4.2) from the main tree
`/Users/jyz/dev/crust`. No app framework: one Swift binary, three rows, 21 launches per row per
sweep, interleaved and order-rotated per round. Five sweeps were taken as the machine freed up; every
single round was contaminated by the repository's own definition (one-minute load 6.6 to 16.6
against a limit of 2.0), so each figure below carries its load.

**Verdict: a GPU-native window presents its first frame 108 ms after exec at one-minute load 6.6
(p95 120), against the recorded 536 to 568 ms WebKit floor, so 5 times faster; at load 14 it is
181 ms, or 3 times faster. Only 6.9 ms of that span is GPU work (drawable wait, encode, commit to
scheduled), so the 10 ms objective is out of reach for a whole process-to-first-frame path: 94 ms of
the 108 is CPU-side init, split almost evenly between Metal device creation (47 ms) and AppKit plus
window plus layer (47 ms). A runtime MSL compile is 1.9 ms warm and 182.5 ms on the first compile of
the session, so it is a once-per-machine warmup, not a per-launch tax.**

## Rows

| Row | What it builds |
| --- | --- |
| `--device` | `MTLCreateSystemDefaultDevice()` and `makeCommandQueue()` only, then exit. No AppKit. |
| `--present` | plus `NSApplication` at `.prohibited`, a borderless `NSWindow` at -4000,-4000, a `CAMetalLayer` (device, `.bgra8Unorm`, `framebufferOnly`), one `nextDrawable`, a clear pass, `commit`, `present`, `waitUntilScheduled` |
| `--pipeline` | `--present` plus `makeLibrary(source:options:)` from a 7-line MSL string and `makeRenderPipelineState`, because runtime shader compilation is what a framework actually pays before its first frame |

## Headline: process to first presented frame

Lowest-load sweep (`results.json`), one-minute load 6.61 to 6.64, 21 of 21 rounds contaminated,
63 of 63 launches clean, every present row got a real drawable:

| Row | Launches | exec→main p50 / p95 | main→present p50 / p95 | exec→present p50 / p95 |
| --- | --- | --- | --- | --- |
| `--device` | 21 | 7.8 / 9.0 | not applicable | not applicable |
| `--present` | 21 | 8.1 / 8.7 | 101.0 / 109.7 | **108.3 / 120.1** |
| `--pipeline` | 21 | 7.9 / 8.6 | 105.9 / 112.2 | **113.9 / 121.3** |

The replication sweep at load 6.93 to 7.18 agrees within 2.5 ms: `--present` main→present
103.5 / 110.9, exec→present 110.8 / 119.1.

Sensitivity to the machine's load, same binary, same 21 launches per row (the fixed-order row is
labelled because its row order was not rotated):

| Sweep | One-minute load | `--present` exec→present p50 / p95 |
| --- | --- | --- |
| `results.json` | 6.61 to 6.64 | **108.3 / 120.1** |
| `results-replicate.json` | 6.93 to 7.18 | 110.8 / 119.1 |
| `results-load8.json` | 7.72 to 7.88 | 128.9 / 162.3 |
| `results-load14.json` | 13.99 to 14.47 | 181.3 / 221.1 |
| `results-fixed-order.json` (not rotated) | 14.44 to 16.56 | 231.0 / 335.0 |

Fastest single first frame seen: 102.5 ms from exec at load 6.6.

## Where the span goes

`--present` row, lowest-load sweep, p50 / p95 in ms:

| Stage | p50 / p95 | What it is |
| --- | --- | --- |
| exec→main | 8.1 / 8.7 | dyld plus Swift runtime plus static initialisers |
| main→queue | 47.2 / 53.0 | `MTLCreateSystemDefaultDevice` plus `makeCommandQueue` |
| main→window | 93.9 / 102.2 | plus `NSApplication.shared`, activation policy, `NSWindow`, `CAMetalLayer`, `orderBack` |
| main→drawable | 95.5 / 103.7 | plus `nextDrawable` |
| drawable wait | 1.4 / 1.5 | the `nextDrawable` call itself |
| encode | 1.6 / 1.8 | render pass plus clear plus `endEncoding` |
| commit→scheduled | 3.9 / 4.3 | `commit` and `waitUntilScheduled` |
| main→present | 101.0 / 109.7 | |

The GPU-attributable slice, drawable wait plus encode plus commit to scheduled, is 6.9 ms p50 and
7.6 ms p95, and it barely moves with load: 6.9 ms at load 6.6, 11.4 ms at load 14.4. The two big
blocks are CPU-side and both scale with contention: Metal device creation reads 47.2 ms here, 67.6 ms
at load 14.4 and 77.3 ms at load 16.5, while the AppKit plus window plus layer block holds near
47 ms until load 14 pushes it to 91 ms. That is why the same binary spans 108 to 231 ms.

## Pipeline build cost

`makeLibrary(source:)` plus `makeRenderPipelineState`, measured inside the `--pipeline` row:

- warm, 21 launches at load 6.6: library 0.98 ms p50 / 1.15 p95, pipeline state 0.92 ms p50 / 1.18
  p95, combined 1.9 ms p50 and 2.3 ms p95.
- warm at load 14.4: library 1.66 ms, pipeline state 1.60 ms, combined 3.3 ms.
- cold, the first `--pipeline` launch of the session, before any sweep: library 146.7 ms, pipeline
  state 35.9 ms, combined 182.5 ms, n=1. That is the Metal compiler service starting; every later
  process paid the warm figure.

On `main→present` the `--pipeline` row costs 4.9 ms more than `--present` in the lowest-load sweep
while its build is 1.9 ms, and 12.4 ms more at load 14.4 while its build is 3.3 ms, so the compile
accounts for about a third of the difference and the rest is round-to-round noise.

## Method notes worth keeping

- **Row order and load cannot be separated after the fact, so rotate.** An earlier 21-launch sweep
  ran rows always in device, present, pipeline order while its one-minute load climbed 14.44 to
  16.56 and read 231.0 ms p50 for `--present`; the rotated sweep held 13.99 to 14.47 and read
  181.3 ms. Both order and load differ there, so the 50 ms is not attributable to order alone, and
  the runner now reverses the order on every second round so a later sweep carries no ambiguity.
- **Load dominates every other variable**, 108 ms at load 6.6 against 231 ms at load 16.5. Nothing
  here is a quiet-machine number: load never fell below 6.6 while measuring, so 108 ms is an upper
  bound on this hardware, not a floor.
- **An offscreen `.prohibited` window still mints drawables.** All 105 present launches across the
  five sweeps acquired a real `CAMetalDrawable` at -4000,-4000 after `orderBack(nil)`, so no
  activation is needed for the present path. The binary carries a private render-target texture
  fallback for a nil drawable; it never fired, and no row had to be ordered front.
- **The frontmost app was `ghostty` before the first launch and after the last.** No `activate`, no
  `makeKeyAndOrderFront`, no `open -a`, no `osascript`, no screenshot, no window over the owner's
  work.

## Files

- `scripts/perf/gpu/metal/metal-first-frame.swift`: the three rows, 200 lines
- `scripts/perf/gpu/metal/runner.ts`: interleaved, rotated, per-stage p50/p95, load per round
- `scripts/perf/gpu/metal/stats.ts`: percentile and per-row summary arithmetic
- `scripts/perf/gpu/metal/build-run.sh`: `swiftc -O` then the runner
- `scripts/perf/gpu/metal/results.json`: the headline sweep, `results-replicate.json`,
  `results-load8.json`, `results-load14.json`, `results-fixed-order.json`: the load and order series

## Reproduce

```sh
scripts/perf/gpu/metal/build-run.sh --runs 21 --out scripts/perf/gpu/metal/results.json
```
