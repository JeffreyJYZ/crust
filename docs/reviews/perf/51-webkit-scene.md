# Lane H: the complex scene on WebKit

Status: measured. Both variants and the controls are `cost` mode at 600 forced-completion frames
each, plus `latency` at 200 samples and the frame-0 parity readback, then five 300-frame sweeps at the
two screen sizes. Everything ran offscreen on this Mac at load 3.26 to 8.74, so **every run is
contaminated** and labelled as such below.

**One line: at the 3600x2560 reference `batched` completes in 3.00 ms p50 and `unbatched` in 5.00 ms
p50, so removing 1999 draw calls and 2000 CPU transform uploads buys about 2 ms and raises WebContent
CPU per second 7x. At a 900x600 point game window `batched` is 2.00 ms. No frame in any run is over
16.7 ms, and the whole figure is a readback fence, not a fence plus measured work.**

**Artifact status.** Every JSON named without `-prefix` in this report was measured after the bloom and
sampling fix (linear filtering, 8-bit scene target, surface-centred and short-side-scaled radii) in the
runs stamped 2026-12-10T14:03 to 14:10 UTC. `webkit-scene-cost-prefix.json` and
`webkit-scene-latency-prefix.json` are the superseded pre-fix runs and carry `-prefix` so nothing reads
them as current; they must not be ranked against any post-fix number.

## Method

- Window 1800x1280 points at scale 2, canvas and render targets 3600x2560, window at (-12000,-12000),
  `orderBack`, `setIgnoresMouseEvents`, never front, never activated, no cursor, no `open -a`, no
  screenshot. Frontmost was captured before and after every run: `Brave Browser` to `Brave Browser`
  in the cost and parity runs, `ghostty` to `ghostty` in the earlier latency run.
- Every frame's work is issued into private textures, never the canvas, then completed with
  `gl.finish()` and a 1x1 `gl.readPixels` of the composite target. Three phases are timed separately.
  No rAF inside a cost sample, so display cadence cannot cap or inflate it.
- 20 warm frames per content config (0 for the two empty controls), then exactly 600 samples, yielded
  in chunks of 50 so no single `evaluateJavaScript` call carries a 600-frame run.
- `EXT_color_buffer_float` is present, so the bloom targets are **RGBA16F** and the scene target is
  RGBA8, matching the Metal lane; the composite target is RGBA8 because that is what frame 0 is read
  back from. The RGBA8 bloom fallback was not needed and is reported per row.
- CPU per second for the WebContent and WebKit GPU processes from cumulative `proc_pid_rusage` read
  around each config's wall window. Every process is killed by recorded pid and re-counted:
  `survivors=0 leaked=0` in all three runs.
- `sysctl -n vm.loadavg` before and after each run: post-fix cost 3.37 to 3.38, latency 3.26 to 3.37,
  parity 6.75 to 6.75, sweeps 4.41 to 8.74. All are over the 2.0 limit, so every number here is a
  loaded-machine number.

## Controls and variants

600 frames each, milliseconds. `web` and `gpu` are CPU-seconds per second for the WebContent and
WebKit GPU processes.

| row | p50 | p95 | p99 | max | >16.7 | >33 | ceiling fps | enc p50 | read p50 | web | gpu |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| clear (empty) | 1.00 | 1.00 | 2.00 | 5.00 | 0 | 0 | 1000 | 0.00 | 1.00 | 0.026 | 0.107 |
| quad (one full-surface quad) | 1.00 | 2.00 | 3.00 | 3.00 | 0 | 0 | 1000 | 0.00 | 1.00 | 0.016 | 0.074 |
| batched, 500 sprites | 3.00 | 4.00 | 4.00 | 4.00 | 0 | 0 | 333 | 0.00 | 3.00 | 0.010 | 0.055 |
| batched, 1000 sprites | 3.00 | 4.00 | 4.00 | 5.00 | 0 | 0 | 333 | 0.00 | 3.00 | 0.015 | 0.077 |
| **batched, 2000 sprites** | **3.00** | **4.00** | **4.00** | **5.00** | **0** | **0** | **333** | 0.00 | 3.00 | 0.015 | 0.093 |
| batched, 8000 sprites | 4.00 | 4.00 | 5.00 | 5.00 | 0 | 0 | 250 | 0.00 | 4.00 | 0.013 | 0.079 |
| batched, 32000 sprites | 6.00 | 6.00 | 7.00 | 7.00 | 0 | 0 | 167 | 0.00 | 6.00 | 0.009 | 0.052 |
| **unbatched, 2000 sprites** | **5.00** | **8.00** | **9.00** | **10.00** | **0** | **0** | **200** | 0.00 | 5.00 | 0.102 | 0.172 |

Control order is the one the brief asks for: clear < quad < every content variant, and cost rises with
sprite count (500 is 3.00, 1000 and 2000 are 3.00, 8000 is 4.00, 32000 is 6.00). The 500-to-2000 rows
are not separable because the scene's own background and bloom dominate them and the clock quantum is
a third of the row.

The two content variants differ by 2.00 ms p50 (3.00 against 5.00), but by 4.00 ms at p95 (4.00 against
8.00), which is the more honest split: the unbatched variant has a heavy tail from 1999 draw calls and
2000 transform computations plus 2000 uniform uploads. The CPU split names the side: WebContent CPU per
second is **0.015 for `batched` and 0.102 for `unbatched`**, a 7x rise, while the GPU process moves only
0.093 to 0.172. That is the JS half of submission, measured rather than assumed. The pre-fix run at
higher load reported 6.00 and 9.00 for the same two rows; it is kept only as
`webkit-scene-cost-prefix.json` and is not comparable.

## Where the cost goes

- **The whole cost is the readback fence.** `encP50` is 0.00 ms for every batched row (below the 1 ms
  clock quantum) and `finP50` is 0.00, so `cost` is essentially `readP50`: the 1x1 `readPixels` that
  forces completion absorbs the GPU work. That is a legitimate fence, but the number should be read
  as "submit, then wait for the frame", not as "fence cost plus measured work". It also means every
  row has a floor near 1 ms and a resolution of 1 ms.
- **The bloom chain is the bulk of the GPU work per frame and it does not move with sprite count.**
  Bright-pass plus two 9-tap blurs at 1800x1280, then an additive composite over 3600x2560. Arithmetic,
  labelled as arithmetic: the bright pass reads 9.2 MP and writes 2.3 MP, each blur reads and writes
  2.3 MP with 9 fetches per pixel, the composite reads 9.2 plus 2.3 MP and writes 9.2 MP. At
  `RGBA16F` those are 8-byte texels in the scene target and 4-byte in the composite.
- **Sprite fill is small.** 2000 sprites at 48x48 is 4.6 MP of blended quads against a 9.2 MP
  background and 27 MP of bloom traffic, which is why 500 and 2000 sprites cost the same at this
  resolution.
- **The empty controls are not free of the pipeline either**: `clear` still pays the fence at 1.00 ms,
  and `quad` adds a 9.2 MP gradient for no measurable increase, both inside the quantum.

## Bloom audit, and the texel maths

The Metal lane's third defect was a blur uniform passed as a surface size instead of a texel, so all
9 taps clamped to the edge and the bloom had no spread. Checked mine for the same class:

- **The uniform is a texel, not a size.** `bloom()` sets `uDir` to `(1 / S.BW, 0)` for the horizontal
  pass and `(0, 1 / S.BH)` for the vertical one, where `S.BW`/`S.BH` are the sampled target's own
  dimensions, i.e. half the surface. One texel of a 1800-wide target is `1/1800` in UV, so taps 1 to 4
  march 1, 2, 3 and 4 texels and read real neighbours. The values per surface are `1/1800, 1/1280` at
  3600x2560, `1/1280, 1/832` at 2560x1664 and `1/900, 1/600` at 1800x1200. Had the code passed
  `1800`, every tap would have landed on the clamped edge and reproduced exactly the Metal defect.
- **Not the same bug anywhere else.** The pass order (bright → horizontal → vertical → additive
  composite) and the weights were already right, and the bloom targets are genuinely half resolution,
  so the divisor and the texture size agree.
- **Two adjacent mismatches were real and are now fixed**, both found by auditing the same file for
  "does the uniform describe the thing it samples": my samplers were `NEAREST` where Metal's are
  linear, so the bright pass picked one texel where it should average four on a 2:1 minify and the
  composite picked one where it should interpolate on a 2:1 magnify; and my scene target was RGBA16F
  where Metal's is 8-bit. Both now match (LINEAR on every target, `RGBA8` scene). Those two, not a
  missing spread, are what moved this lane's image and its numbers in this revision.

## Latency mode

200 samples of a synthetic `pointerdown` on the canvas, with a real listener, timestamped at handler
entry and compared to the start of the next `requestAnimationFrame` callback. The scene is drawn every
frame of the loop.

| samples | p50 | p95 | max |
|---:|---:|---:|---:|
| 200 | 17.00 | 18.00 | 86.00 |

**What is measured: handler entry to the start of the next rAF callback, not OS input to photon, and
not handler to frame complete.** Offscreen rAF runs at about 55 to 58 Hz on this webview, so this
number is one frame period and is dominated by that cadence rather than by the scene. The Metal lane's
comparable figure (4.2 to 5.0 ms) times handler-to-frame-complete with a forced completion, so **the
two latency numbers are not the same measurement and must not be compared**; only the label is shared.
The 86 ms max is one sample at load 3.26 to 3.37, kept, not trimmed.

## Parity: `batched`, frame 0

- SHA-256: `fb085909640ec716385118f41dd4c0c2dc1090b0defc5514c10ecd8a777a404c`
- Bytes: 36,864,000, exactly 3600x2560x4, RGBA8, rows flipped to top-down order.
- Readback: `gl.readPixels` from the RGBA8 composite target, posted by the page to the harness and
  hashed twice. The page's hash and Bun's hash of the file it received agree exactly.
- Raw RGBA is written under `$TMPDIR` and never committed; the repo keeps the hash, the stats and a
  4x box-downsampled PNG, `docs/reviews/perf/webkit-scene-frame0.png` (242 KB).
- **Against Metal's `790b4f68…`: same image by the spec's test, not the same bytes.** Compared
  pixel-by-pixel with Metal's own readback at
  `$TMPDIR/crust-scene/metal-batched-frame0-3600x2560.rgba`: mean absolute difference
  **0.0018 levels of 255**, 1,207 of 9,216,000 pixels differ (0.013 percent), 543 of those by more
  than 2 levels and one hard edge by 139. The spec voids the comparison only above 2 levels of
  *mean* difference, so the two scenes are the same image. Byte equality is not attainable: the
  transforms are evaluated by different code generators (GLSL float against Swift `Float`), so
  `sin`/`cos` differ in the last bit and hard-edged quads flip the odd edge pixel.
- **That is measured, not assumed.** An identity-preserving rewrite on my side, multiplying the same
  radii by a `uScale` uniform that is exactly 1.0 at 3600x2560, moved my own hash from
  `090e7a44…` to `fb0859…` with the same 0.0018 mean difference against Metal. If a one-bit change in
  one expression can move the hash, two independent implementations never converge on one.
- Content check on the raw bytes: mean R 23.01, G 23.89, B 29.93, and 13.0 percent of pixels above the
  background gradient — identical to Metal's reported means to two decimals, which is stronger parity
  evidence than the hash.
- Colours are the Metal lane's constants from `52-metal-scene.md`: background
  `mix(rgb(0.05,0.06,0.10), rgb(0.015,0.02,0.03), uv.y)`, sprite
  `rgba(fract(i*0.13), fract(i*0.29), 0.55, 0.55)`, particle `rgba(1.0,0.75,0.42, alpha)`, bright pass
  `sat(2*(luma-0.7))`, composite `saturate(scene+bloom)`, blur weights
  `0.227027, 0.194595, 0.121622, 0.054054, 0.016216`. Sprites and particles are hard quads with no
  edge or radial falloff, matching the Metal fragment shaders. The particle-layout caveat in the
  previous revision is resolved: Metal's `Inst` struct now carries `float4 color`.

## What a realistic 2D game would land at

This scene is heavier than a game: 2000 rotated 48 px sprites, 6000 additive particles and a full
bloom chain, at scale 2. A real 2D game at 1x draws 300 to 800 sprites, no bloom or one cheap glow,
and 1.5 to 3 megapixels. The measured game-window row is the honest reference: `batched` at
1800x1200 (900x600 points) is 2.00 ms p50 with the whole bloom chain, and dropping the two
half-resolution bloom passes and two thirds of the sprites puts such a frame well under 1 ms. Treat
every fps figure as a ceiling: cost mode forces completion and never waits for a display, so a real
window is capped by its refresh rate, and this machine ran at load 3.26 to 8.74 across the post-fix
runs, so the absolute numbers carry the load.

## Confounds that survive

- **Load.** Post-fix cost 3.37 to 3.38, latency 3.26 to 3.37, parity 6.75, sweep loads 4.41 to 8.74.
  Nothing here is a clean-machine measurement; the p50s are stable across 600 samples but the max rows
  are not.
- **Clock resolution.** `performance.now()` in WebKit is coarsened, so 0.00 and 1.00 ms are quanta, not
  measurements: the 500/1000/2000 sprite rows are one quantum apart at most, `enc` reads 0.00 and
  `fin` reads 0.00, and `clear` at 1800x1200 lands under one quantum.
- **Fence floor.** Clear-only is 1.00 ms p50 at 3600x2560, so any comparison at a fixed parameter
  inherits a ~1 ms additive constant; a crossing or a ratio at these sizes does not.
- **Bloom bandwidth is estimated, not isolated.** Keeping the chain identical in both variants means
  this lane cannot price the bloom passes separately from the composite; only the sprite half changes.
- **Format path.** The scene target is RGBA8 and the bloom targets RGBA16F, matching Metal; the RGBA8
  bloom fallback is untested on this machine.
- **Latency definition.** Handler-to-rAF-entry, dominated by the 55 to 58 Hz offscreen cadence, and not
  comparable to the Metal lane's handler-to-complete figure.

## Screen-sized surfaces: five alternating sweeps

The 3600x2560 surface is twice this panel, so the reference rows above price bloom over 9.2 MP that
no real window draws. Two honest sizes were measured with the scene unchanged except for the two
surface-dependent rules below: same colours, same pass order, same weights, same quad sizes, 300
forced-completion frames per row, controls first.

- **Centred on the surface**: centre is `(w/2, h/2)`, so nothing hangs off a smaller frame.
- **Radii scale with the short side**: orbit radii and particle radii are multiplied by
  `s = min(w, h) / 2560`. That is exactly `1.0` at 3600x2560, so the reference image and the parity
  hash are unchanged, and `0.46875` at 1800x1200 and `0.65` at 2560x1664.

Five sweeps, alternating small and large (small, large, small, large, small), one process each. Load
is recorded per sweep and every sweep is over the 2.0 limit.

| sweep | size | load before → after | row | p50 | p95 | >16.7 | fps |
|---|---|---|---:|---:|---:|---:|---:|
| 1 | 1800x1200 | 8.74 → 8.74 | clear | 0.00 | 1.00 | 0 | >2000† |
| 1 | 1800x1200 | | quad | 0.00 | 1.00 | 0 | >2000† |
| 1 | 1800x1200 | | batched | 2.00 | 3.00 | 0 | 500 |
| 1 | 1800x1200 | | unbatched | 4.00 | 5.00 | 0 | 250 |
| 2 | 2560x1664 | 6.32 → 6.21 | clear | 1.00 | 1.00 | 0 | 1000 |
| 2 | 2560x1664 | | quad | 1.00 | 1.00 | 0 | 1000 |
| 2 | 2560x1664 | | batched | 2.00 | 3.00 | 0 | 500 |
| 2 | 2560x1664 | | unbatched | 3.00 | 4.00 | 0 | 333 |
| 3 | 1800x1200 | 4.57 → 4.52 | clear | 0.00 | 1.00 | 0 | >2000† |
| 3 | 1800x1200 | | quad | 0.00 | 1.00 | 0 | >2000† |
| 3 | 1800x1200 | | batched | 2.00 | 2.00 | 0 | 500 |
| 3 | 1800x1200 | | unbatched | 3.00 | 3.00 | 0 | 333 |
| 4 | 2560x1664 | 4.41 → 4.41 | clear | 1.00 | 1.00 | 0 | 1000 |
| 4 | 2560x1664 | | quad | 1.00 | 1.00 | 0 | 1000 |
| 4 | 2560x1664 | | batched | 2.00 | 3.00 | 0 | 500 |
| 4 | 2560x1664 | | unbatched | 3.00 | 4.00 | 0 | 333 |
| 5 | 1800x1200 | 4.88 → 4.73 | clear | 0.00 | 1.00 | 0 | >2000† |
| 5 | 1800x1200 | | quad | 0.00 | 1.00 | 0 | >2000† |
| 5 | 1800x1200 | | batched | 2.00 | 3.00 | 0 | 500 |
| 5 | 1800x1200 | | unbatched | 3.00 | 3.00 | 0 | 333 |

† `0.00` is below the `performance.now()` resolution, so the implied fps is a lower bound of 2000, not
a measurement of one.

**p50 per sweep, with the median and the spread between sweeps**

| size | row | sweep p50s | median | spread |
|---|---|---|---:|---:|
| 1800x1200 | clear | 0.00, 0.00, 0.00 | 0.00 | 0.00 |
| 1800x1200 | quad | 0.00, 0.00, 0.00 | 0.00 | 0.00 |
| 1800x1200 | batched | 2.00, 2.00, 2.00 | 2.00 | 0.00 |
| 1800x1200 | unbatched | 4.00, 3.00, 3.00 | 3.00 | 1.00 |
| 2560x1664 | clear | 1.00, 1.00 | 1.00 | 0.00 |
| 2560x1664 | quad | 1.00, 1.00 | 1.00 | 0.00 |
| 2560x1664 | batched | 2.00, 2.00 | 2.00 | 0.00 |
| 2560x1664 | unbatched | 3.00, 3.00 | 3.00 | 0.00 |

- **The spread is at most one clock quantum, on one row, at the smaller size.** `unbatched` at
  1800x1200 moved 4.00, 3.00, 3.00 as load fell from 8.74 to 4.57; the two later sweeps at load 4.5 to
  4.9 agree exactly. Everything else is identical across sweeps, which says the 1 ms quantum, not the
  machine, is what limits resolution here.
- **No frame is over 16.7 ms in any row of any sweep**, so both variants fit 60 Hz at both sizes on
  this machine even at load 8.74. Frames over 33 ms: zero everywhere.
- **The order of the two sizes is not what a pixel-count argument predicts**: `batched` is 2.00 at
  both, and `unbatched` is 3.00 at 2560x1664 against a 3.00 median at 1800x1200. At these sizes the
  frame is dominated by the fixed submission and composite path, not fill, which matches the Metal
  lane's finding of roughly a millisecond of fixed cost. Do not read the 1800 row as cheaper because
  it is smaller: it is cheaper by at most one quantum on one row.
- **Surface-only floor**: `clear` is 0.00 at 1800x1200 and 1.00 at 2560x1664, and `quad` adds nothing
  measurable over it at either size — the gradient costs less than a quantum at 2.2 MP and about one
  at 4.3 MP.
- **Residual clipping, stated rather than hidden.** The scaling rule is exactly what was asked
  (`min(w, h)`), but at 1800x1200 it does not fully contain the particle field: the reference field
  already reaches r = 1460 on a surface whose half-height is 1280, and `1460 * 0.46875 = 684` against
  a half-height of 600. About 12.9 percent of particle indices (those with `mod(...) > 1220`) put their
  centre off the top or bottom edge. Sprites are fully contained (`420 * 0.46875 = 197`). Making the
  particle field fit would need `s = min(w,h)/2920`, which would also shrink the 3600x2560 reference to
  0.877 and break the parity image, so it was not applied; the numbers above price the requested rule.
- **Raw JSON**: `docs/reviews/perf/webkit-scene-sweep-{1..5}.json`. The two single-sweep files from the
  previous revision measured the un-scaled, un-re-centred scene and were deleted with it.

## Reproduce

```sh
# reference surface, 600 frames, full control ramp
bun scripts/perf/scene/webkit/run.ts --mode cost    --out docs/reviews/perf/webkit-scene-cost.json
# latency and parity at the reference surface
bun scripts/perf/scene/webkit/run.ts --mode latency --out docs/reviews/perf/webkit-scene-latency.json
bun scripts/perf/scene/webkit/run.ts --mode parity  --out docs/reviews/perf/webkit-scene-parity.json
# five alternating sweeps, 300 frames each
for sweep in 1 3 5; do
  bun scripts/perf/scene/webkit/run.ts --mode cost --size 1800x1200 --frames 300 \
    --out docs/reviews/perf/webkit-scene-sweep-$sweep.json
done
for sweep in 2 4; do
  bun scripts/perf/scene/webkit/run.ts --mode cost --size 2560x1664 --frames 300 \
    --out docs/reviews/perf/webkit-scene-sweep-$sweep.json
done
```

`paced` exists and stays off. Both refusals were run: `--mode paced` exits 1 naming the missing
`--visible`, and `--visible` without `CRUST_SCENE_VISIBLE=1` exits 1 naming the approval it needs.

## Files

- `examples/perf-probe/public/scene/frame.html`, `scene-glsl.js`, `scene-gl.js`, `scene-draw.js`,
  `scene-modes.js`, `scene-driver.js`, `spec.json`
- `scripts/perf/scene/webkit/boot.ts`, `webview.ts`, `results.ts`, `stats.ts`, `cost.ts`, `latency.ts`,
  `parity.ts`, `png.ts`, `report.ts`, `run.ts`
- `docs/reviews/perf/webkit-scene-cost.json`, `webkit-scene-latency.json`, `webkit-scene-parity.json`,
  `webkit-scene-sweep-1.json` to `webkit-scene-sweep-5.json`, `webkit-scene-frame0.png` — **all
  post-fix**
- `docs/reviews/perf/webkit-scene-cost-prefix.json`, `webkit-scene-latency-prefix.json` — **pre-fix,
  superseded, named so no run reads them as current**
