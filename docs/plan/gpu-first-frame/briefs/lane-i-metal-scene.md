# Lane I: the complex scene on Metal

Implement the shared scene (`scene-spec.md`, read it first) in the existing Metal probe and measure it.

## Deliverable, write it first

- `docs/reviews/perf/52-metal-scene.md`
- `scripts/perf/gpu/metal/scene/`

## Requirements

- Implement `batched` and `unbatched` exactly as `scene-spec.md` defines them: same animation formulas,
  same blend modes, same pass order, `.rgba16Float` bloom targets, same 3600x2560 surface.
- Frame 0 of `batched` must be read back as raw RGBA plus SHA-256 for the parity check, rendered into
  a private texture so no drawable wait enters the timing.
- `cost` mode: 600 frames per variant, forced completion per frame (`waitUntilCompleted`), reporting
  p50/p95/p99/max, frames over 16.7 ms and over 33 ms, implied fps ceiling, GPU time per frame from
  `gpuStartTime`/`gpuEndTime`, and CPU encode time.
- `latency` mode: 200 samples of the scene's own input handler invoked programmatically, to the next
  presented frame, p50/p95, labelled handler-to-present, not OS input to photon.
- `paced` mode must exist but stay off by default behind `--visible`, because the owner has not
  approved a window on his screen. Refuse `--visible` unless `CRUST_SCENE_VISIBLE=1` is set.

## Method discipline

- One blocking foreground call per run. Never background plus a timer.
- Control rows first: clear-only and one full-surface quad, then the content variants; cost must rise
  with sprite count.
- Offscreen only: negative coordinates, `orderBack`, `setActivationPolicy(.prohibited)`, never front,
  never activate, no cursor. Capture frontmost before and after, report both, kill by pid, assert none
  survive.

## Report contents

- Both variants with numbers, plus controls
- The parity hash for `batched` frame 0
- Where the frame goes: encode, GPU, bloom bandwidth
- What a realistic 2D game would land at, in fps
- The reproduce command

## Rules

- One tree, no worktree. No commit, no push.
- `rg`, never `grep`; `fd`, never `find`; explicit paths only.
- No `sed`, no `python3`, no `sleep` waits.
- `bun run check:lines` must pass; every file under 200 lines.
- DO NOT WASTE TURNS: batch every independent call.