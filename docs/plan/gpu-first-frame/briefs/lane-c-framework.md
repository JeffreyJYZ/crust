# Lane C: what a GPU-native framework pays before its first frame

Owner question: what would crust lose and gain if its render layer were GPU-native, Rune/GPUI
style? This lane answers from source what such a launch costs, so the numbers from the two probe
lanes can be read against a real framework rather than a bare Metal window.

## Deliverables, write the report FIRST

- `docs/reviews/perf/43-gpu-framework-cost.md` only. No source changes, no new instrument.

## Read, do not build

Sources, all read-only:

- `~/dev/experiments/rune` (the live clone; do not fetch, do not build, no cargo, no bun install)
- GPUI itself wherever the clone resolves it (`~/.cargo/registry/src/**/gpui-*`, or a vendored path
  inside the clone)
- crust's own launch path in this repo for the comparison column: `src/app.ts`, `src/cli/**`, and
  the darwin platform `src/platform/darwin/**`

## What to enumerate

Between `exec` and the first presented frame, list every step a Rune app pays that a crust app does
not, and every step crust pays that Rune does not. For each: what it is, where it lives (file:line),
whether its cost is published anywhere in that repo, and whether it would survive a rewrite of crust
onto a GPU renderer.

Expect these to matter, verify each rather than assuming:

- runtime init: Rune's wasm runtime (wasmtime) versus crust's Bun process
- GPU/window init: GPUI renderer and window setup
- shader or pipeline compilation, if it happens at first frame
- asset or font load before first paint
- crust's WKWebView spawn and page load, the 536-568 ms floor this whole probe exists to explain
- crust's bridge server, which a native renderer would not need

## Report contents

- A table: step, which system pays it, cost if published, evidence (file:line), known or inferred
- The two or three biggest unknowns that only a running spike could answer
- One short verdict paragraph: whether a GPU-native crust plausibly reaches the 10 ms objective, or
  whether it trades one floor for another
- Anything found that contradicts the premise that GPU-native startup is inherently fast

## Rules

- Read-only outside your report path. No commit, no push.
- No build, no `cargo`, no `bun install`, no launching any app.
- `rg`, never `grep`; `fd`, never `find`; never run either from `/` or `~`; always pass the explicit
  path.
- DO NOT WASTE TURNS: do as much as possible in one turn, batch every independent call.
- Every file under 200 lines.