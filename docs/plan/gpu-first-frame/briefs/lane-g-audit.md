# Lane G: audit the two limit harnesses before their numbers become a verdict

Two lanes measured the same three axes on opposite stacks and disagree in one direction that
matters: direct Metal crosses at 1.78M quads and 109k draw calls against WebKit's 400k and 28k, yet
WebKit is 10 percent *cheaper* on the fill axis, which is the opposite of what a native pipeline
should do. Before those numbers become a verdict, verify the two harnesses measure the same thing.

## Deliverable, write it first

- `docs/reviews/perf/49-instrument-audit.md`

## Read

- `docs/reviews/perf/47-webkit-limit.md`, `docs/reviews/perf/48-metal-limit.md`
- `scripts/perf/limit/**` and `examples/perf-probe/public/limit/**`
- `scripts/perf/gpu/metal/limit/**` and its `results.json`
- Both JSON result files, so every claim is checked against the raw rows, not the prose

## Questions, each answered with evidence

1. **Forcing parity.** WebKit forces completion with `gl.finish()` plus a 1x1 `readPixels`; Metal
   waits on `waitUntilCompleted` against a private texture. A readback has its own cost. Measure each
   stack's cheapest config as a floor (clear only) and report both floors, so a reader can subtract
   them. Say whether the crossing points move when the floors are removed.
2. **Shader parity for the fill axis.** Is the MSL loop the same arithmetic as the GLSL loop, the same
   iteration count, same precision qualifiers, same early-exit behaviour, same operand types? Quote
   both shaders side by side. If they differ, the fill comparison is void and must be reported as
   void rather than as a win for either side.
3. **Work parity for geometry.** Both instanced, same vertex count, same transform maths, same cull
   and blend state, same attachment format? Name any difference.
4. **Sample parity.** WebKit takes 1.5 s windows over 3 rounds; Metal takes 27 frames over 3 rounds.
   Is the p50 computed over comparable frame counts, and does either include warmup frames?
5. **Measurement floor.** WebKit's `performance.now()` is coarsened to 1 ms. Where does that bias the
   cheapest configs, and does any crossing on the cheapest axis sit inside the coarsening?
6. **Anything else** that would make one stack look better for reasons that are not the stack.

## Report contents

- A confound table: confound, direction (favours which stack), size if measurable, verdict
- The corrected comparison: for each axis, the two crossings, and whether the ordering survives the
  corrections
- A one-line answer: is the 4x geometry and draw-call separation real, and is the fill inversion real
- If a correction cannot be made from existing data, say exactly what a rerun must change

## Rules

- Read-only outside your report path. Do not run either measurement; re-deriving arithmetic from the
  JSON is expected, running the sweeps is not.
- No commit, no push.
- `rg`, never `grep`; `fd`, never `find`; explicit paths only.
- Every file under 200 lines.