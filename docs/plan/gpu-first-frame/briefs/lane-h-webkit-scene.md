# Lane H: the complex scene on WebKit

Implement the shared scene (`scene-spec.md`, read it first) in the crust probe app and measure it.

## Deliverable, write it first

- `docs/reviews/perf/51-webkit-scene.md`
- `examples/perf-probe/public/scene/` and `scripts/perf/scene/webkit/`

## Requirements

- Implement `batched` and `unbatched` exactly as `scene-spec.md` defines them, including the
  animation formulas, blend modes, bloom pass order and the half-float fallback reporting.
- Frame 0 of `batched` must be readable as raw RGBA plus SHA-256 for the parity check.
- `cost` mode: 600 frames per variant, forced completion per frame (`gl.finish()` then a 1x1
  `readPixels`), reporting p50/p95/p99/max of frame cost, frames over 16.7 ms and over 33 ms, and the
  implied fps ceiling. Sample WebContent and GPU process CPU per second for each variant.
- `latency` mode: 200 samples of a synthetic `pointerdown`, handler timestamp to the start of the next
  frame, p50/p95, labelled as handler-to-frame-start, not OS input to photon.
- `paced` mode must exist but stay off by default behind `--visible`, because the owner has not
  approved a window on his screen yet. If `--visible` is passed without `CRUST_SCENE_VISIBLE=1` in
  the environment, refuse and say why.

## Method discipline

- One blocking foreground call per measurement run, never a background run plus a timer.
- Control rows first: an empty scene and a single full-screen quad must be cheaper than every content
  variant, and cost must rise with sprite count. Report the controls beside the results.
- Offscreen only: negative coordinates, `orderBack`, never front, never activate, no cursor. Capture
  the frontmost app before and after, report both names, kill everything by recorded pid, assert zero
  survive.

## Report contents

- The two variants, both with numbers, plus the controls
- The parity hash for `batched` frame 0
- Where the cost goes: page JS, gluing, GPU wait, bloom passes
- What a realistic 2D game would land at, in fps, with the caveat that cost-to-fps is a ceiling
- The reproduce command

## Rules

- One tree, no worktree. No commit, no push.
- `rg`, never `grep`; `fd`, never `find`; explicit paths only.
- No `sed`, no `python3`, no `sleep` waits.
- `bun run check:lines` must pass; every file under 200 lines.
- DO NOT WASTE TURNS: batch every independent call.