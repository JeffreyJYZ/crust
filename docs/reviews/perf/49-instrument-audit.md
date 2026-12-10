# Lane G: instrument audit of the two limit harnesses

Status: read-only. Nothing was re-measured here; every figure is re-derived from
`docs/reviews/perf/webkit-limit.json` and `scripts/perf/gpu/metal/limit/results.json`, and every
harness claim is checked against the source that produced it. Read: reports 47 and 48, `spec.json`,
`limit-gl.js`, `limit-driver.js`, `scripts/perf/limit/{run,stats,configs}.ts`, and
`scripts/perf/gpu/metal/limit/{main,ramps,shaders,stats,summary,runner}`.

## One line

The draw-call separation (about 3.7x) is measured on both sides and survives; the 4x geometry
separation is not measured at all, only extrapolated across a sweep that stopped 3.3x under the
budget, and it collapses to roughly 1.1 to 1.5x; the fill inversion points to WebKit but its size is
not resolvable with one round at one bracket point against a 1 ms clock, and `48-metal-limit.md`
states its direction backwards.

## Confound table

| # | Confound | Evidence | Direction | Size | Verdict |
|---|---|---|---|---|---|
| 1 | **Asymmetric sweep depth, geometry.** WebKit's ramp fired twice (100k -> 200k -> 400k) and stopped on a row 3.3x under budget; Metal continued past the spec cap to 6.4M | `webkit-limit.json` has one row per added value; `ramps.swift` lists the continuation points to 6.4M | favours Metal | turns 4.5x into <=1.5x | **fatal to the geometry claim** |
| 2 | **Thin bracket points, fill.** WebKit's 512 ms row is 2 rounds (16, 17); its 1024 row is 1 round, 45 frames. Metal has 3 runs x 24 frames at both ends | raw `rows` vs `curves.b.rows` | unknown | swings WebKit's crossing 495 to 560 | **fill size unresolved** |
| 3 | **Different interpolation schemes.** WebKit interpolates in `log(value)`; Metal's `summary.ts` interpolates nothing and the prose numbers were computed in linear value | `stats.ts:94-97` vs `summary.ts:106-123` | favours Metal's fill figure | 373 vs 465 at fill, 25 percent | **scheme must be unified** |
| 4 | **Different completion mechanisms.** WebKit pays `gl.finish()` plus a 1x1 `readPixels` through ANGLE; Metal pays `waitUntilCompleted` on a private texture | `limit-driver.js:50-56`, `stats.swift:27-29` | favours Metal | floor 1.00 vs 0.338 ms | crossings unaffected, absolutes affected |
| 5 | **Differing host load.** WebKit 4.33 to 5.79; Metal 4.51 to 8.40, its later rounds at 6.4 to 7.8 | `conditions.rounds` vs `axisLoads` | favours WebKit | unquantified | both sweeps contaminated, Metal's more |
| 6 | **Warmup asymmetry.** WebKit warms each config once (400 ms) before round 1 and discards nothing per round; Metal discards 3 frames of every config every round | `run.ts:102-107`, `ramps.swift:95-117` | slight favour to Metal's cleanliness | small, p50 over 45+ frames | acceptable, note only |
| 7 | **1 ms clock, WebKit.** `performance.now()` is coarsened, so every cheap row reads exactly 1.00 or 2.00 | 8 geometry rows and 4 calls rows at 1.00 | none at the crossings | none at crossings, fatal below 20k | geometry shape under 100k unmeasured |
| 8 | **Per-frame pipeline constant, Metal.** The `v_inst` pipeline costs 0.44 to 0.60 ms per frame at every instance count | controls `d` and `e` in `results.json` | favours WebKit at UI scale | 0.68 ms at N=200 | Metal geometry is slower than WebKit below 400k |

## Corrected comparison

Every crossing below is recomputed from the raw rows in the same interpolation space. "Linear" means
interpolated in the parameter, which is the correct space because both axes are linear in it;
"log" is what 47 used.

| Axis | WebKit, measured | WebKit, same-scheme | Metal | Ratio | Ordering survives? |
|---|---|---|---|---|---|
| geometry, quads | no crossing inside 400k (5.00 ms, one round) | extrapolated 1.18M to 1.57M | 1.78M raw, 1.84M with the constant removed | 1.1x to 1.5x | **no: 4.5x is not a measurement** |
| fill, iterations | K = 518 linear (516 log) | 518 | 465 linear (373 log) | 1.11x WebKit at linear, 1.38x at log | **sign yes, size no** |
| draw calls | 29,931 linear (28,217 log) | 29,931 | 109,211 linear (106,593 log) | 3.65x linear, 3.78x log | **yes** |

The 3.9x in 48 comes from dividing its own linear Metal figure by WebKit's log figure (28,217 against
109,000). Computed in one space it is 3.65x or 3.78x; the difference is immaterial to the finding and
material to the method.

### 1. Forcing parity and the floors

Floors, from the control rows: WebKit's `null` row is 1.00 ms total, with `enc` 0.00, `fin` 0.00 and
`read` 1.00 across all three rounds, so the whole WebKit floor is the readback and `gl.finish()` never
blocks. Metal's `z` control is 0.338 ms wall and 0.023 ms GPU. The two floors differ by 0.66 ms, and
WebKit's is also the coarsening quantum, so its true floor is somewhere in 0 to 1 ms and unknowable.

**A constant floor cannot move a crossing.** The interpolation is
`t = (B - c1) / (c2 - c1)` with `B = 16.7`. Subtracting the same `f` from `c1`, `c2` and the budget
gives `((B-f) - (c1-f)) / ((c2-f) - (c1-f))`, which is the identical `t` and therefore the identical
value. So no crossing in either report moves when the floors are removed, and the floor is not a
confound for any crossing verdict. It is a confound for any comparison made *at a fixed parameter*:

- geometry at 400k: WebKit 5.00 raw is 4.00 of work; Metal 4.459 raw is 4.12 of work. 48's "within
  0.5 ms of each other" is an artefact of two similar floors, and after removal WebKit's vertex path
  is marginally the cheaper, not "the same".
- geometry at 200 quads: Metal is 0.705 ms GPU against a 0.023 ms clear, i.e. 0.68 ms of work for one
  instanced quad; WebKit cannot be distinguished from a clear at that size because its floor is 1 ms.
  The expensive small-N row is Metal's, which is the opposite of the axis's headline.
- fill at K=1: WebKit 1.00 is its quantised floor and carries no information; Metal is 0.645 wall,
  0.398 GPU. The first fill point on the WebKit curve is therefore not a datum.

### 2. Shader parity for fill

The two fragment shaders are the same arithmetic, quoted side by side:

```glsl
// spec.json / limit-gl.js, GLSL ES 300, precision highp float
float v = vUv.x * 0.7071 + vUv.y * 0.2929 + uTick * 0.0001;
for (int i = 0; i < uK; i++) {
    v = v * 0.999 + 0.001;
    v = fract(v * 1.0001 + 0.0001);
}
outColor = vec4(v, 1.0 - v, fract(v * 3.0), 1.0);
```

```metal
// shaders.swift, MSL, float is 32-bit
float v = in.uv.x * 0.7071 + in.uv.y * 0.2929 + tick * 0.0001;
for (int i = 0; i < k; i++) {
    v = v * 0.999 + 0.001;
    v = fract(v * 1.0001 + 0.0001);
}
return float4(v, 1.0 - v, fract(v * 3.0), 1.0);
```

Same constants, same two-operand dependent chain, same iteration count driven by a uniform, no early
exit, same `fract`, same 32-bit precision (`highp float` in GLSL ES 3.0 is 32-bit; MSL `float` is
32-bit), same full-surface coverage (`aQuad * 2.0 - 1.0` over a 0..1 strip), same `bgra8Unorm`
attachment, no depth, no blend, no MSAA on either side. **The fill comparison is therefore valid in
kind and must not be declared void on shader grounds.** Its problem is statistical, not structural.

### 3. Work parity for geometry

Both instanced (WebKit `drawArraysInstanced`, Metal `drawPrimitives(instanceCount:)`), both 4 vertices
per instance as a triangle strip, both 24x16 device-pixel quads, both the same `mod(fi*17, 3600)` /
`mod(fi*13, 2560)` placement, the same `tick*0.017 + fi*0.37` angle, the same `cos/sin * 120` offset,
the same y flip, the same uv colour, one draw call per frame, depth and blend off, same attachment
format, same 3600x2560 surface.

Differences that exist:

- **WebKit's `mod` is `mod`, Metal's is `fmod`.** Identical for positive operands, and both operands
  here are positive, so no divergence.
- **The instance index arrives differently**: `gl_InstanceID` from the driver versus `[[instance_id]]`.
  No cost difference, but it is why the Metal lane also needs the `v_index` variant for axis C.
- **Metal carries a fixed 0.44 to 0.60 ms pipeline constant** that no instance count changes
  (`d` flat at 0.698 to 0.705 from N=1 to 200, `e` at 0.259). WebGL's instanced path has no measured
  equivalent: at N=200 its cost is inside the 1 ms floor. So the two instanced pipelines are *not*
  the same cost curve even though they are the same work.
- **The draw-call axis is not the same per-call operation.** WebKit does `uniform1f` then
  `drawArrays`; Metal does `setVertexBytes(4 bytes)` then `drawPrimitives`. Both are one uniform write
  and one call, and the difference between them is exactly the stack cost being measured, so this is
  the axis's subject rather than a fault. It does mean the absolute nanoseconds on the two sides are
  not comparable as "API overhead" without naming that WebKit's number contains ANGLE and IPC.

### 4. Sample parity

- **WebKit**: one 1.5 s synchronous window per (config, round), three rounds with a rotating order,
  so p50 is taken over 45 to 2324 frames depending on cost, then the three round p50s are medianed.
  No frames are discarded; warmup is a single 400 ms pass per config before round 1 only.
- **Metal**: 27 frames per (config, round), the first 3 discarded, inside a 1.5 s budget; slow configs
  over 100 ms skip the discard and take 5 frames. Three rounds, then the per-round p50s are medianed
  with `pct()`.

So the p50 is comparable in kind, not in count: at the cheap end WebKit has 20 to 50 times more frames,
and at the expensive end it has fewer (45 frames at fill K=1024 against Metal's 72). Warmup is included
in WebKit's first round only, and the rotating order spreads that across a different config each round,
so one of its three round medians per config can carry cold-start.

**The thinness lands on the fill bracket.** WebKit's 512 row is two rounds (16 and 17, median 16.5) and
its 1024 row is one round of 45 frames, which is the thinnest datum in either sweep, and it is the
point that decides the fill crossing.

### 5. Measurement floor

WebKit's 1 ms coarsening puts four geometry values (twelve rows) and the first four calls values at
exactly 1.00 or 2.00. Consequences:

- Every "flat at 1 ms" geometry statement below 20,000 quads is the quantiser, not the stack. The axis
  has no resolvable shape below 100,000.
- The 400,000 row is 5.00, five quanta up, so it is a real signal but with +-1 ms on a 4 ms work figure.
- **No crossing sits inside the coarsening** on any axis: fill is at 10 to 34 ms, calls at 9.5 to 24 ms.
- **The gap between the two fill crossings does sit inside it.** A 1 ms move at WebKit's 512 datum moves
  its crossing from 497 to 555 in the uncorrected curve, which straddles Metal's 465 once Metal's own
  +-1 ms is added. That is the reason the fill verdict has to be "direction only".

### 6. Anything else

- **Load was higher during the Metal sweep** (4.51 to 8.40, with rounds 2 and 3 at 6.4 to 7.8) than
  during the WebKit sweep (4.21 to 5.79). If anything that inflates Metal's costs, so the draw-call
  ratio is a floor rather than a ceiling.
- **`48-metal-limit.md` contradicts itself on fill.** Its table says 465 against 516, and its prose
  says "direct Metal is 10 percent cheaper per dependent pixel iteration". A *lower* crossing means
  Metal reaches the budget at fewer iterations, which is Metal being more expensive, and the measured
  slopes agree: WebKit 0.0313 ms per iteration against Metal 0.0335. The sentence has the sign
  backwards, and the report's own headline verdict should have read "WebKit about 7 percent cheaper per
  iteration, or a tie within error", never a Metal win.
- **WebKit's whole per-frame cost is the readback.** `fin` is 0.00 on every row and `read` is the total,
  so `gl.finish()` is doing nothing and the expressed cost is "submit, then read one pixel". That is a
  legitimate fence, but a reader should know the number is a readback round trip, not a fence.
- **Neither sweep runs to a refusal.** WebKit stopped at its cap, Metal at the spec cap for fill and at
  a chosen 300k for calls, so every "ceiling" above is a chosen endpoint, not a hardware wall.
- **The `implied fps` column in both reports is `1000 / cost`,** so it is the same quantity as the cost
  and adds nothing; do not treat the two as independent agreement.

## What a rerun must change

1. **Geometry, WebKit.** Continue the ramp to at least 2.4M quads, i.e. past Metal's crossing, with the
   same doubling and at least two rounds at each point above 400k. This is the only way the axis can
   produce a number; the current 4.5x cannot be repaired by arithmetic. The cap in `spec.json` is
   400,000 and `rampAdditions` respects it, so the cap has to move, not the loop.
2. **Fill, WebKit.** Run at least three rounds at 512 and 1024 and re-measure the crossing from a
   bracket that is not the thinnest pair in the sweep, or better, add 768 so the crossing is bracketed
   by two well-sampled points.
3. **Both, interpolation.** Pick one space. Recommend linear in the parameter for both lanes, because
   both axes are linear in their parameter; apply it in `stats.ts` as well as `summary.ts` and state it
   in `spec.json` so the next reader cannot disagree.
4. **Both, floors.** Report each stack's clear-only floor as a first-class row in the comparison table
   and state that crossings are floor-invariant, so nobody subtracts a floor from a crossing again.
5. **Load.** Both sweeps need a window under 2.0, or the two must be run interleaved in one process so
   the drift is shared. Given this machine's floor, that means CI.

## Files

- `docs/reviews/perf/webkit-limit.json`: 69 rows, 3-round medians, floors and per-phase splits
- `scripts/perf/gpu/metal/limit/results.json`: 87 samples, 4 curves, 12 axis loads
- `examples/perf-probe/public/limit/spec.json`: the workload the shader comparison quotes
- `scripts/perf/limit/stats.ts`: log-space crossing
- `scripts/perf/gpu/metal/limit/summary.ts`: no interpolation, prose supplies the numbers


