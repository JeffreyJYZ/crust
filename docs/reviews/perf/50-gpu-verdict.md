# Would a GPU-native crust be faster than the WebView?

The question was runtime smoothness, game-style content, "GPU rendered like Rune". This answers it
from measurement on this machine, not from the premise that GPU is faster.

## Method

Two stacks, identical geometry, identical shader arithmetic, identical surface (1800x1280 points at
scale 2, 3600x2560 pixels), offscreen windows, forced completion so the display link cannot cap or
inflate a sample:

- WebKit `webgl2` inside a crust app, plus `canvas2d` as the CPU-raster control
- direct Metal in a minimal Swift window

Each stack ramped three axes until it crossed the 16.7 ms budget: instanced quads (N), a
full-surface fragment loop (K dependent iterations per pixel), and separate draw calls (D of one quad
each). Crossings are interpolated; floors are subtracted separately.

Reports: `47-webkit-limit.md`, `48-metal-limit.md`, `49-instrument-audit.md`. Raw rows:
`webkit-limit.json`, `scripts/perf/gpu/metal/limit/results.json`.

## Corrected comparison

`49-instrument-audit.md` invalidated part of the first read, and the corrected numbers are these:

| axis | WebKit | Metal | corrected ratio | note |
| --- | --- | --- | --- | --- |
| geometry, instanced quads | no crossing, endpoint 400k at 5 ms | 1.78M | **1.1x to 1.5x** | WebKit's ramp stopped 3.3x under budget, so its crossing is extrapolated (1.18M to 1.57M) |
| fill, K iterations/pixel | ~497 to 555 | 465 | **WebKit about 7 percent cheaper** | thin data: two rounds at 512, one at 1024; slopes 0.0313 against 0.0335 ms per iteration |
| draw calls, D of one quad | 29,931 | 109,211 | **3.7x** | the only gap that survives correction, and it is a floor because Metal ran under heavier load |
| canvas2d rects (control) | 29,818 | n/a | n/a | 22 of 37 ms at 100k is issuing `fillRect` on the page thread |

The first report claimed 4.5x on geometry and a Metal win on fill. Neither survives: the geometry
ratio came from comparing a WebKit endpoint against a Metal crossing, and the fill sentence had its
own sign backwards.

Where Metal is actually slower: below about 400k quads its fixed pipeline cost dominates. 200 quads
cost 0.705 ms of GPU time against a 0.023 ms clear, while WebKit cannot be told apart from a clear at
the same size. Native wins asymptotically, not at app scale.

## What the surviving difference means

Only the draw-call axis separates the stacks, and it separates them in thread cost, not in frame time:

```
WebKit   ~0.79 microseconds per draw, spent on the page thread that also runs app logic
Metal    40-124 nanoseconds to encode plus ~64 nanoseconds to issue on the GPU
```

So a draw-call-heavy frame in crust lands on the same thread as the game loop, which is where jank
appears under load. That is a real architectural difference, and it is the one a native renderer
removes.

## The answer

For a game-like scene, a GPU-native crust would not be "much faster". crust's WebGL path already
holds 60 fps at 400,000 animated quads and 29,900 draw calls, which is beyond realistic 2D and most
3D scenes; Rune on the same machine is not faster at those sizes either. A rewrite would buy about
1.5x more geometry and 3.7x more draw calls before the same budget, and nothing at all on shader
work.

The rewrite is justified only by a product that genuinely needs more than ~30k draw calls per frame,
or by latency and multi-threaded submission, neither of which these numbers measure. It is not
justified by "GPU" as such: WKWebView already composites, rasterises and runs WebGL on the GPU.

## Caveats, stated rather than buried

- Every round was contaminated by ambient load (4.3 to 8.4 one-minute load), so figures are paired
  and directional; a quiet-host rerun would move all of them.
- Forced completion measures cost per frame, deliberately not presentation. Present cadence and input
  latency are unmeasured on both stacks.
- WebKit's `performance.now()` is coarsened to 1 ms, which limits the cheapest configs, not the
  crossings.
- WebKit's sample includes a 1x1 readback flush; a constant floor does not move an interpolated
  crossing, which `49-instrument-audit.md` shows algebraically.
- Offscreen windows are paced differently on the two stacks (about 55 Hz WebKit, 122 Hz Metal), which
  is why intervals were never used as the metric.

## What would change this answer

1. A real workload above 30k draw calls per frame.
2. Measured input-to-photon latency, where a single process should beat a three-process pipeline.
3. A 120 Hz display, which no display on this machine has (built-in panel is 60 Hz).