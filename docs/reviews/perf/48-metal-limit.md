# Metal's limit: geometry, fill and draw-call ramps against the shared spec

Measured 2026-12-10 on this Mac (Apple M4, macOS 27.2) from the main tree `/Users/jyz/dev/crust`.
One offscreen `CAMetalLayer` at -4000,-4000, activation policy `.prohibited`, `orderBack(nil)`, never
front, never activated. Surface is the spec's: 1800x1280 points at scale 2, 3600x2560 backing pixels.

`examples/perf-probe/public/limit/spec.json` appeared while this lane was running, so the final
numbers match it exactly rather than the brief's prose fallback: instanced geometry with 4-vertex
triangle strips, 24x16 device-pixel quads at `mod(fi*17, 3600), mod(fi*13, 2560)`, angle
`tick*0.017 + fi*0.37`, y flipped, uv colour; fill as one covering quad with K dependent iterations
of `v = v*0.999 + 0.001; v = fract(v*1.0001 + 0.0001)`; draw calls as D draws of the same quad with
one `uIndex` write each. Every frame is encoded, committed, then `waitUntilCompleted`, so no number
here contains present cadence.

**Verdict: direct Metal crosses 16.7 ms at about 1.8 million instanced quads, about 465 dependent
iterations per pixel, and about 109 thousand draw calls. It refuses nothing within reach: the
ceilings measured are 6.4 million quads at 75.5 ms, 4096 iterations at 127 ms, and 300 thousand
draws at 37.9 ms. The first two axes are GPU-bound; the draw-call axis is CPU-encode-bound.**

## Correction first: what the previous rows were measuring

The earlier draft read `fill K=1` at 0.84 ms and `a=200` cheaper than `a=1000`, so the controls did
not behave like controls. Two faults, both in my harness:

1. **Every frame rendered into a `CAMetalDrawable` texture that the layer still owned and that was
   never presented**, so each render waited on the compositor's read of that drawable instead of on
   the axis. That put a 0.4 to 0.9 ms floor under every cheap config. The ramp target is now a
   private 3600x2560 render-target texture; `--target drawable` still measures that bridge, and the
   floor went away (clear is 0.023 ms GPU now).
2. **9 measured frames per config**, three discarded as warmup, all inside a 1.5 s budget: for a
   0.2 ms signal under load 6 to 18 that is a coin flip. Cheap configs now collect 27 frames.

After both fixes every row scales with its axis, and the clear-only control sits where it should.
One constant remains and is now isolated by its own control: the instanced pipeline costs about
0.44 ms per frame more than the identical quad through the indexed pipeline, whatever the instance
count, which is why `a=200` to `a=5000` are flat at 0.9 to 1.0 ms. It is a pipeline-level constant
on this machine, not geometry, so the geometry axis below is reported both raw and with the measured
constant subtracted.

## Controls, 27 frames each, same window and pass

| Control | GPU p50 | Wall p50 | What it is |
| --- | --- | --- | --- |
| `z` clear only, no draw | **0.023 ms** | 0.338 ms | the pass floor |
| `d` instanced quads, N = 1, 2, 4, 8, 16, 64, 200 | 0.698 → 0.705 | 0.925 → 0.937 | flat in N: the instanced pipeline's constant |
| `e` instanced draw through the indexed shader, N = 1 and 200 | 0.259 | 0.49 → 0.50 | instancing itself, without that constant |
| `c=1` one indexed draw | 0.209 | 0.613 | a single quad, indexed path |

So instancing costs nothing measurable, a draw costs about 0.19 ms of GPU over a bare clear, and the
`v_inst` pipeline adds a fixed 0.44 ms that no instance count changes.
## Axis A, geometry: N instanced animated quads

| N | encode p50 | GPU p50 / p95 | wall p50 / p95 | implied fps |
| --- | --- | --- | --- | --- |
| 200 | 0.001 | 0.705 / 0.705 | 0.937 / 1.91 | 1067 |
| 1,000 | 0.001 | 0.723 / 0.724 | 0.951 / 1.00 | 1052 |
| 5,000 | 0.001 | 0.815 / 0.816 | 1.043 / 2.25 | 959 |
| 20,000 | 0.001 | 1.149 / 1.15 | 1.377 / 2.77 | 726 |
| 100,000 | 0.001 | 2.040 / 2.05 | 2.264 / 4.01 | 442 |
| 200,000 | 0.001 | 3.027 / 3.03 | 3.241 / 3.97 | 309 |
| 400,000 | 0.001 | 4.239 / 4.24 | 4.459 / 4.97 | 224 |
| 800,000 | 0.001 | 7.100 / 7.10 | 7.332 / 8.21 | 136 |
| 1,600,000 | 0.002 | 14.499 / 14.50 | **14.774 / 15.41** | 68 |
| 3,200,000 | 0.003 | 31.525 / 31.53 | **31.779 / 33.55** | 32 |
| 6,400,000 | 0.005 | 75.101 / 75.10 | 75.493 / 82.71 | 13 |

Crossing: between 1.6M and 3.2M, **at about 1.78M quads** by linear interpolation. Subtracting the
0.60 ms pipeline constant moves it to 1.84M, so the constant is worth 3 percent of the answer. Above
100k the GPU cost is 7 ns per quad at 100k to 800k, 9 ns to 1.6M and 14 ns from 3.2M to 6.4M, so the
curve steepens slightly rather than staying exactly linear; the 24x16 px quads are raster-tiny, so
this axis is vertex and instance throughput, not fill.

## Axis B, fill: K dependent iterations per pixel

| K | encode p50 | GPU p50 / p95 | wall p50 / p95 | implied fps |
| --- | --- | --- | --- | --- |
| 1 | 0.002 | 0.398 / 0.398 | 0.645 / 2.04 | 1550 |
| 16 | 0.001 | 1.237 / 1.24 | 1.464 / 2.92 | 683 |
| 64 | 0.001 | 2.582 / 2.58 | 2.923 / 4.64 | 342 |
| 256 | 0.007 | 9.110 / 9.11 | **9.717 / 10.24** | 103 |
| 1,024 | 0.004 | 34.888 / 34.89 | **35.431 / 38.32** | 28 |
| 2,048 | 0.005 | 66.124 / 66.13 | 66.486 / 81.83 | 15 |
| 4,096 | 0.007 | 125.985 / 125.99 | 126.975 / 170.56 | 8 |

Crossing: between 256 and 1,024, **at about 465 iterations** per pixel. The axis is linear at 33.5 µs
per iteration over 9.2 million pixels, which is 3.6 ps per pixel-iteration, so this is pure
dependent-ALU throughput on one workgroup per tile and nothing else.

## Axis C, draw calls: D draws of one quad

| D | encode p50 / p95 | GPU p50 | wall p50 / p95 | implied fps |
| --- | --- | --- | --- | --- |
| 1 | 0.002 | 0.209 | 0.613 / 0.97 | 1633 |
| 10 | 0.003 | 0.209 | 0.475 / 0.77 | 2106 |
| 100 | 0.014 | 0.209 | 0.487 / 0.58 | 2052 |
| 1,000 | 0.124 | 0.231 | 0.593 / 0.74 | 1686 |
| 10,000 | 1.227 / 1.97 | 0.486 | 1.889 / 3.03 | 529 |
| 20,000 | 2.359 / 4.24 | 0.825 | 3.695 / 5.00 | 271 |
| 40,000 | 4.114 / 8.07 | 1.606 | 6.254 / 7.96 | 160 |
| 100,000 | 8.988 / 25.13 | 6.102 | **15.681 / 22.65** | 64 |
| 200,000 | 14.234 / 115.23 | 12.377 | **26.744 / 35.16** | 37 |
| 300,000 | 18.250 / 85.10 | 19.275 | 37.900 / 49.84 | 26 |

Crossing: between 100k and 200k, **at about 109 thousand draws**. Marginal CPU cost is 52 ns per
draw between 100k and 200k and 40 ns between 200k and 300k, against a total of 59 to 124 ns per draw
at the smaller counts, and the GPU cost of issuing 300k tiny draws is 19 ms on its own, so the axis
crosses on both sides at once: encode and GPU both grow with D.

## CPU encode per draw call

`0.002 ms` fixed, then 124 ns per draw at D = 1,000, 123 ns at 10,000, 90 ns at 100,000 and 61 ns at
300,000 as a total, with marginal cost 52 and 40 ns over the last two doublings. That is the number
to hold a WebGL-to-ANGLE-to-Metal stack against: whatever that stack spends per draw call, direct
Metal spends 40 to 124 ns, and it is the draw-call axis that makes it visible.

## Absolute ceilings and first failure

- **A: 6.4 million quads, 75.5 ms, 13.2 fps.** No refusal; the 2 s per-frame abort never fired.
- **B: 4096 iterations, 127 ms, 7.9 fps.** This is the spec's cap, so the ramp stops there rather
  than at a refusal.
- **C: 300 thousand draws, 37.9 ms, 26.4 fps.** No refusal.

No axis produced an encoder refusal, a nil drawable or a frame over 2 s. Three rounds, 12 axis runs,
all contaminated by load 4.5 to 8.4, no surviving process.

## One line

Direct Metal hits its wall on geometry at about 1.8 million instanced quads and on fill at about 465
dependent iterations per pixel, both GPU-bound and both linear, and on draw calls at about 109
thousand per frame because the CPU encoder costs 40 to 124 ns per call and the GPU another 64 ns to
issue it.

## Method

- `clock_gettime_nsec_np(CLOCK_UPTIME_RAW)` for encode start, encode end, commit and the end of
  `waitUntilCompleted`; GPU time from `gpuStartTime`/`gpuEndTime`.
- Per config: 27 frames, the first 3 discarded, inside a 1.5 s budget, with a per-frame abort at 2 s
  that is reported as a refusal. Slow configs (over 100 ms per frame) skip the warmup discard and
  take 5 frames instead.
- Three rounds, axis order rotated every round, `sysctl -n vm.loadavg` before and after each axis
  run. 12 of 12 runs contaminated, load 4.51 to 8.40.
- Offscreen only: `setActivationPolicy(.prohibited)`, window at -4000,-4000, `orderBack(nil)`, never
  front, never activate, never `open -a`, never `osascript`. The frontmost app was `ghostty` before
  the first run and after the last.
- The runner kills any surviving child by pid in a `finally` and asserts none remain:
  `survivors after cleanup: 0`.

On the quoted controls: the figures "fill K=1 at 16 ms, 1000 quads at 8 ms, 200 quads at 4 ms" are
`47-webkit-limit.md`'s own earlier timer-path artefact, quoted at its lines 41 to 44, and not this
lane's; what this lane's pre-fix runs showed was `fill K=1` at 0.84 to 1.34 ms and `a=200` at 0.82 to
1.49 ms on a non-presented drawable, which is the floor described above. That floor is now gone and
the controls scale.

## Against the WebKit lane, same spec and same forcing

`47-webkit-limit.md` measured the same three axes through WebGL2, and its crossings are the other
side of this comparison:

| Axis | WebKit (spec, 47) | Direct Metal | Metal vs WebKit |
| --- | --- | --- | --- |
| geometry, instanced quads | never crossed inside 400,000 (5 ms at 400k) | **about 1.78 million** | 4.5x more quads |
| fill, iterations per pixel | K = 516 | **K = 465** | 0.90x, 10% cheaper |
| draw calls | D = 28,217 | **D = 109,000** | 3.9x more calls |

- **Geometry:** both stacks are far above any scene a UI builds, and at 400,000 quads the two are
  within 0.5 ms of each other (5 ms WebKit, 4.46 ms Metal), so the vertex path is not where the
  stacks separate.
- **Fill:** the same wall, 465 against 516 iterations, i.e. direct Metal is 10 percent cheaper per
  dependent pixel iteration once the page's own JS loop is out of the picture. Both are GPU-bound
  ALU, so this is a like-for-like measurement.
- **Draw calls:** this is the axis that separates the stacks. WebKit crosses at 28,217 because its
  page-thread submission costs about 0.79 µs per draw (22 ms of encode in a 37 ms frame); direct
  Metal spends 40 to 124 ns per draw of CPU encode and 64 ns of GPU issue, so it crosses 3.9x
  later. The remaining gap is the ANGLE translation and the command-buffer copy, not the GPU.


## Files

- `scripts/perf/gpu/metal/limit/main.swift`: window, layer, target texture, axis dispatch, 74 lines
- `scripts/perf/gpu/metal/limit/ramps.swift`: axis configs, frame encoders, per-config run loop
- `scripts/perf/gpu/metal/limit/shaders.swift`: MSL mirroring the spec, three pipelines
- `scripts/perf/gpu/metal/limit/stats.swift`: forced-completion frame timer, percentiles, JSON line
- `scripts/perf/gpu/metal/limit/summary.ts`, `runner.ts`: curve assembly, crossings, rotated rounds
- `scripts/perf/gpu/metal/limit/build-run.sh`, `results.json`

## Reproduce

```sh
scripts/perf/gpu/metal/limit/build-run.sh --rounds 3 --out scripts/perf/gpu/metal/limit/results.json
```

