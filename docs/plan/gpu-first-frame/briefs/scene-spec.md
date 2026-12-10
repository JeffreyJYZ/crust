# Shared scene specification for the complex-render comparison

Both stacks implement exactly this. Numbers are fixed here so neither lane can tune its way to a win.

## Surface

1800x1280 points at scale 2, so 3600x2560 pixels. Same window as every other probe in this series.

## Content, two variants

`batched`:

- background: one full-surface quad, vertical gradient computed in the shader, no texture
- sprites: 2000 instanced quads, each 48x48 px, alpha blended, rotated, animated
- particles: 6000 instanced quads, each 8x8 px, additive blended, animated
- bloom: bright-pass at half resolution, threshold 0.7, separable 9-tap gaussian, horizontal then
  vertical, then an additive composite pass
- total: about 8 draw calls per frame

`unbatched`: the same scene, except the 2000 sprites are 2000 separate draw calls with per-draw
transform upload. Everything else identical. This variant exists to price submission, not pixels.

## Animation, deterministic

Per index i and frame counter f:

- sprite position: `x = centerX + 600 * sin(0.013 * f + i * 0.11)`, `y = centerY + 420 * cos(0.009 * f + i * 0.07)`
- sprite rotation: `0.4 * sin(0.02 * f + i)`
- particle position: radial from centre, `r = 60 + ((i * 37 + f * 3) mod 1400)`, `a = i * 0.618`
- particle alpha: `0.3 + 0.2 * sin(0.05 * f + i)`

No random numbers anywhere: the scene must be reproducible from `(i, f)` alone.

## Blend and precision

- sprites: `srcAlpha`, `oneMinusSrcAlpha`
- particles: `srcAlpha`, `one` (additive)
- bloom targets: half-float if the stack offers it (WebGL2 `EXT_color_buffer_float`, Metal
  `.rgba16Float`), otherwise RGBA8 with the fallback reported
- all geometry is a unit quad, scaled per instance, no textures, so there is no asset parity problem

## Parity check

Render frame 0 of `batched`, read the framebuffer back, and write a PPM or raw RGBA plus a SHA-256.
Both stacks report the hash and the mean absolute difference against each other. If the difference
exceeds 2 levels of 255, the two scenes are not the same image and the comparison is void until fixed.

## Measurement

Both stacks, both variants:

1. `cost`: 600 frames, forced completion per frame, report per-frame cost p50/p95/p99/max, frames over
   16.7 ms and over 33 ms, implied fps ceiling. This works offscreen.
2. `paced`: optional, only with the owner's explicit go-ahead, because it needs a real 60 Hz frame
   clock, offscreen cadence throttles WebKit near 55 Hz and Metal near 122 Hz. Report observed frame
   intervals, dropped frames and jank (interval over 2x median).
3. `latency`: 200 samples of a synthetic pointer-down, handler timestamp to the start of the next
   presented frame; report p50/p95 and label exactly what is measured, since neither side is
   injecting real OS input.

Every run records `sysctl -n vm.loadavg` before and after and labels rounds over 2.0 contaminated.
Offscreen discipline always: negative coordinates, `orderBack`, never front, never activate, never
`open -a`, no cursor movement, kill by recorded pid.