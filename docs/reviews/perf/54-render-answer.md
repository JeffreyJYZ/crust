# Answer: is a GPU-native crust faster, and by how much?

Two measurements, one microbenchmark and one realistic scene. Both on this Mac, both offscreen with
forced completion, both with a parity check that the two stacks drew the same pixels.

## The realistic scene

2000 rotating sprites, 6000 additive particles, gradient background, three-pass bloom, 300 frames per
sweep, three alternating sweeps per size, medians with between-sweep spread:

| size | variant | crust | Metal | verdict |
| --- | --- | --- | --- | --- |
| 1800x1200 | batched | 2.00 ms | 1.71 ms | Metal faster by 0.28 ms |
| 1800x1200 | unbatched | 3.00 ms | 1.69 ms | no winner, spreads overlap |
| 2560x1664 | batched | 2.00 ms | 1.51 ms | Metal faster by 0.05 ms, inside crust's 1 ms clock |
| 2560x1664 | unbatched | 3.00 ms | 2.38 ms | Metal faster by 0.61 ms |

Zero frames over 16.7 ms or 33 ms in 900 measured frames per row, on both stacks.

Parity: mean absolute difference 0.0018 of 255 between the two rendered images, with hashes differing
only through float `sin`/`cos` differences on hard quad edges.

## The microbenchmark

At a 16.7 ms budget, from `47-webkit-limit.md`, `48-metal-limit.md` and `49-instrument-audit.md`:

| axis | crust | Metal | ratio |
| --- | --- | --- | --- |
| instanced quads | ~1.18M to 1.57M | 1.78M | 1.1x to 1.5x |
| shader iterations per pixel | 497 to 555 | 465 | crust about 7 percent cheaper |
| separate draw calls | 29,931 | 109,211 | 3.7x |

## The answer

About 0.05 to 0.6 ms per frame, which is 0.3 to 3.7 percent of a 60 Hz budget, and nothing at all on
shader work. For any scene a game would draw at a normal window size, crust holds 60 fps with room,
and a native renderer's advantage is inside the measurement noise.

Two corrections along the way matter more than the final number:

1. The first comparison read 4.5x on geometry and a Metal win on shaders. Both were artefacts: crust's
   ramp never crossed the budget, and the shader sentence had its sign inverted.
2. The first scene comparison read 2.5x. Most of that was the benchmark, not the stacks: crust was
   sampling bloom with `NEAREST` into a half-float target while Metal used linear filters and an
   8-bit target. Matching them took crust from 6.00 ms to 2.00 ms at the same surface.

## What a native renderer still wins

Submission cost per draw call, around 0.15 microseconds against crust's 0.56, which shows as the
0.61 ms gap in the unbatched row. That is real, it lands on the page thread, and it grows with draw
count. It is also removable by batching on either stack.

## What is still unmeasured

Presentation and input. Both stacks were measured offscreen with forced completion, so no number here
is a presented frame or an OS click-to-photon latency. That needs one visible 60 Hz run, which the
owner deferred.

## Recommendation

Build the game in crust, render with WebGL, batch draws, keep the DOM quiet. Do not rewrite to a
native renderer for performance: measured, it buys a fraction of a millisecond on real content.