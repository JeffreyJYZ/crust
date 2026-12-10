# Lane C, second half: what a GPU-native frame costs at runtime

Read-only, no build. Sources: `~/dev/experiments/rune` at `5a46ad3ed` (`research/12`, `29`, `33`,
`34`, the paint and upload paths), crust's `01-baseline.md`, `03-renderer.md` and `scripts/perf/**`.
Every number is quoted from the file named beside it; nothing was measured in this lane.

**No GPUI source exists to read.** Rune does not build GPUI, and `~/.cargo/registry/src/*/gpui-*`
matches nothing. GPUI appears only as a subject in `research/01-gpui-zed-warp.md`. So the question
is answered from Rune's own renderer, the GPU-native path a crust rewrite would copy, plus that
research for GPUI's record.

## 1. Per frame, step by step

"Per frame" means every drawn frame; a window with nothing new calls `Presented::unchanged` and
takes no drawable at all (`window/draw.rs:190-233`; `window/presented.rs:12-27`).

| Step | Who pays | Cached or per frame | Evidence |
|---|---|---|---|
| input and queued handlers | app thread | per frame with input | `window/draw.rs:20-60`; `runtime/frame.rs:617-700` |
| app `poll` | app thread | every drawn frame; 98% of calls found no change in a measured app | `runtime/frame.rs:590-620`; `research/33-real-bottlenecks.md` item 8 |
| view fn, flatten, Taffy layout | app thread | **only when dirty** (`needs_commit`) | `runtime/frame.rs:148-156`, commits `:606,870`; `research/33` item 6 |
| text shaping (Parley) | app thread | **only on a cache miss**, keyed by a 64-bit hash of text, spans, style, scale, wrap | `text.rs:4,629-666,703-724` |
| animation step (springs, tracks, scroll, growth) | app thread | every frame; cheap | `runtime/frame.rs:1006-1030` |
| paint: poses, clips, layers, glyphs to `Instance`s | app thread | **every drawn frame, whole tree**: `self.instances.clear()` then rebuild | `runtime/paint/build.rs:11-14` |
| glyph quads | app thread | **re-emitted every frame; onscreen text has no cached quads** (0.4-1.2 ms per scroll frame, 21-37% of it) | `research/33` item 7; `runtime.rs:6959-6994` |
| offscreen culling | app thread | evaluated per frame | `runtime/paint/build.rs` bounds/`seen`; `research/32-engine-plan.md` item 7 |
| `El::cache` offscreen raster | GPU, then skipped | **retained until its paint-state hash changes** | `runtime/paint/cache_layer.rs:1-50` |
| instance upload | app thread + GPU copy | diffed in 64-instance blocks; only changed spans written | `render/upload.rs:99,509-550` |
| batch rebuild | app thread | **only when an instance's `params` change**, otherwise batches reused | `render/upload.rs:361-368,549,581-587` |
| glyph atlas upload | GPU | only dirty rows / new pages | `render/upload.rs:292-322` |
| encode + submit | app thread | every drawn frame | `window/draw.rs:419-449` |
| present and vsync | display link + GPU | every drawn frame; `desired_maximum_frame_latency` 2 steady (3 drawables), 1 for the first second after launch | `window.rs:855`; `window/launch_drawables.rs`; `window/draw.rs:451-457` |
| skip an unchanged frame | app thread | compares this frame's instances to the last | `window/draw.rs:217-233`; `window/presented.rs:12-27` |
| rasterise (clear + instanced quads) | GPU | every drawn frame, full target | `render.rs:1644-1661,1498-1558` |
| page JS + rAF | crust: WebContent | every frame | `01-baseline.md` |
| style, layout | crust: WebContent | only when the DOM changes | `03-renderer.md` (no flag moved frame time); inferred from the model |
| canvas paint / drawing | crust: WebContent | every frame the canvas redraws | `01-baseline.md` workload |
| composite | crust: WebKit GPU process | every frame | `17-startup-objective.md:148`, `25-startup-sample-analysis.md:30-39` |

## 2. The single biggest per-frame difference

**Rune does its whole frame on the thread that also handles input — tree walk, glyph quads,
instance upload and submit — while WebKit moves the same work to a WebContent process and a GPU
process, so a crust app's own thread stays free during a frame.**

Evidence for the crust half: the baseline runs 54.6 fps with **0 long tasks over 50 ms** while
200 canvas rects repaint every tick (`01-baseline.md:19-24`); the Bun thread is not in that frame
path. Evidence for the Rune half: `build()` runs inside `frame_step` on the event thread
(`runtime/frame.rs:1038`, `window/draw.rs:395-449`), and its measured cost sits there.

Consequence, not just a location: Rune's smoothness budget is spent on the thread that must also
deliver keystrokes, so a 14.8 ms commit frame is 14.8 ms of input lag as well
(`research/33` item 1). WebKit pays that in another process and the page feels it as frame
latency, not keystroke latency.

## 3. 200 animated rectangles plus 60 rows of text

- **One-off**: view, layout and shaping, on the first commit only. 60 rows of text whose strings
  and widths do not change are shaped once and cached by `shape_key` (`text.rs:4,629-666`). Glyph
  rasterisation goes to the atlas once, and later uploads only dirty rows
  (`render/upload.rs:292-322`).
- **Per frame, transform or opacity motion**: the animation step (`runtime/frame.rs:1006-1030`),
  then `build()` re-emits ~260 instances (`runtime/paint/build.rs:11`). Translation and scale land
  in `rect`/`radii`/`uv` and opacity in `fill`'s alpha (`render.rs:218-236`), not in `params`, so
  batches are **not** rebuilt (`render/upload.rs:549`), and **no text is reshaped and no atlas
  pixel is touched** — the 60 rows' instances are rebuilt but their glyphs are the same atlas
  entries. The exception is rotation, which opens an offscreen layer and adds a pass per turned
  node (`runtime/turn.rs:58-79`).
- **Upload**: the diff is block-granular (64 instances), so 200 scattered animated rects rewrite
  most of a ~260-instance buffer, about 16 KB. Rune's own encode figure for a 2,000-instance
  steady frame is **54.3 µs**, and **83.0 µs** with all 2,000 scrolling (256 KiB staged)
  (`research/34-own-gpu-plan.md:139-140`).
- **Draw calls**: not one per rectangle. One vertex buffer, one `pass.draw(0..4, a..b)` per
  image/glyph batch (`render.rs:1498-1558`), so 2-3 calls for this scene.
- **Two costs the count hides**. First, glyph quads are re-emitted for all onscreen text every
  frame: 0.4-1.2 ms per scroll frame in Rune's audit, 21-37% of it, and "onscreen text has no
  cached quads" (`research/33` item 7). 60 rows make that the largest per-frame CPU item.
  Second, any **state change** in the same frame runs the full view: 1.4-2.1 ms for a virtualized
  list resize, 14.8 ms for the chat keystroke, 18-20 ms for a resize step (`research/33` items
  1 and 5). An app that sets state every tick pays that; one that animates scene tracks does not.
- **Opt-in escape hatch**: `Renderer::with_springs` plus `present_at` uploads geometry once and
  animates translation/opacity in the shader, with no rebuild and no upload (`render.rs:959-968`,
  `render/upload.rs:422`, `gpu/springs.rs:1-3`). Today only `pixels.rs:554` uses it, so the
  default path rebuilds and re-uploads every frame.
- **Scrolling**: an offset-only scroll (fixed content height) moves poses and re-emits instances,
  with no relayout and no reshape. A list that mounts new rows does more: Rune's audit finds the
  virtual window shift re-runs the whole view, so the new rows are built, flattened, laid out and
  shaped, and the old ones dropped (`research/33` items 1 and 3). Text that was already shaped and
  is only moving is not shaped again (`text.rs:629-666`).

## 4. One clear and one quad pass at 1800x1280 at scale 2

The target is 1800 x 1280 points at scale 2 = 3600 x 2560 = **9,216,000 pixels (9.2 MP)**. Rune
clears the whole target with a `LoadOp::Clear` and draws every instance into it in one pass
(`render.rs:1644-1661`), so this is the per-frame fill floor.

**No source in either repo measures a bare clear at this size.** What exists:

| Source | Size | Figure |
|---|---|---|
| Rune `CHANGELOG.md:448-453` | 5K window (14.7 MP) with a large panel | frame pass **13 ms -> 4.5 ms** after bands replaced full-area erf shadow shading |
| Lane B `scripts/perf/gpu/metal/results.json` | 900x600 (0.54 MP) | `commitToScheduledMs` p50 2.6-8.1 ms, i.e. scheduling, not fill |
| `01-baseline.md` | 1800x1280 at scale 2, 200 rects + 60 rows, WebKit | frame p50 22 ms / p95 25 ms at load 4.27 |

The 5K row is shading-bound, not fill-bound, so it is an upper bound on a heavy pass, not a
clear cost. **Arithmetic, labelled as arithmetic, not measurement:** one colour write per pixel
is 36.9 MB for `Bgra8Unorm` (4 B) or 73.7 MB for `Rgba16Float` (8 B); at ~120 GB/s of unified
memory bandwidth on an M4-class part that is ~0.31 ms or ~0.61 ms, and the quad pass that shades
those pixels costs the same order again, roughly **0.6-1.2 ms**. Against 16.7 ms at 60 Hz that is
invisible; against 8.33 ms at 120 Hz it is 7-14% of the budget, before the app thread's own
paint and upload. It is **not** the reason a GPU-native app misses a frame — Rune's misses come
from CPU work (below).

## 5. What this implies at 60 and at 120 Hz

**At 60 Hz (16.7 ms), and what it does not imply.** Rune's own real-app audit, headless at scale
2, gives thread-CPU p50 per drawn frame from **1.16 ms** (agent client scroll) to **21.8 ms**
(notes reader scroll), with p95 up to 26.1 ms (`research/33` frame table). The frames that miss
8.3 ms are rebuild frames: a resize step of a virtualized list costs 18-20 ms and 228-241 of 336
frames miss; a keystroke 14.8 ms; the notes reader's cursor step 6.4 ms with 30 of 96 over
(`research/33` items 1, 5, 6). A pure animation frame, by contrast, is the paint plus encode
path: 0.4-1.2 ms of glyph quads, ~0.1-0.3 ms of wgpu overhead, 54-83 µs of encode
(`research/34-own-gpu-plan.md:139-140`). That is comfortably under 16.7 ms and under 8.33 ms too.

So the implication is narrow and specific: **a crust app on a GPU renderer at 60 Hz is limited
by how often it rebuilds its view, not by the GPU.** It does not imply 60 Hz becomes free: the
poll, the pending-update path and any per-tick state update still run on the event thread.

**At 120 Hz (8.33 ms).** The same split, tighter. Rune's GPU springs path (~0.01 ms CPU per tick,
`research/34-own-gpu-plan.md:155`) and the `present_at` upload-once path fit; the default rebuild path does not
fit a scroll that mounts rows or a resize. This is why Rune's own plan targets the frame budget
in commit and paint, not in the GPU layer (`research/32-engine-plan.md`, `research/33`).
For crust today the comparison is unfavourable in one direction only: its measured 22-24 ms
p50 is **vsync-quantised and load-contaminated** at load 4.27, not a raster cost, so it cannot be
used to claim a GPU renderer wins at 120 Hz. No published measurement shows a crust-shaped GPU
app sustaining 120 Hz with a realistic view.

**What it does not imply:** that a GPU renderer removes the 120 Hz ceiling. Presentation is still
a display link and a CA transaction (`window/draw.rs:451-467`), a 120 Hz panel only helps while
the link runs, and every cost on the event thread still delays the next present.

## 6. What contradicts "a GPU renderer is automatically smoother"

- **Rune deliberately skips damage-region redraw.** `research/12-research-rendering.md:207-219`
  records the decision: Metal drawables are not preserved, partial repaint needs a full-frame
  texture plus a blit, the measured blit only pays above ~70% damage, and "the benefit is battery
  and thermals, not feel". So its frame is a full clear and a full instance list; smoothness has
  to come from CPU cost, not from drawing less.
- **It is a full repaint of the model too.** Every drawn frame clears and rebuilds all instances
  (`paint/build.rs:11`), and every visible glyph quad is re-emitted (`research/33` item 7). A
  text-heavy window is *more* work per frame than WebKit, which composites unchanged text as a
  texture and only repaints what changed.
- **Everything shares one thread.** View, layout, paint, upload, encode and submit all run inside
  the event loop (`runtime/frame.rs:1038`, `window/draw.rs:395-449`). That is why Rune's audit
  finds over-budget frames from view rebuilds rather than from the GPU.
- **Rune's measured misses are ordinary jank.** 228-241 of 336 resize frames over 8.3 ms, 102 of
  242 in the notes reader, 30 of 96 on a cursor step (`research/33`). A GPU canvas renderer does
  not by itself fix a view that rebuilds on every step.
- **crust's baseline is already GPU-composited** and holds 54.6 fps with 0 long tasks on the
  measured workload (`01-baseline.md:19-24`); the difference a rewrite buys is where the work
  sits and how deterministic it is, not "GPU instead of CPU".

## 7. What a GPU renderer skips, named against WebKit

- **Style and layout**: WebKit skips both when the DOM and its styles do not change; Rune skips
  both when no commit is pending (`runtime/frame.rs:148-156`). Equivalent.
- **Paint**: WebKit keeps layer backing stores and repaints only invalidated content; Rune
  repaints the entire window's instances every drawn frame, while reusing the glyph atlas and
  optional `El::cache` rasters. Rune does **not** win this row; it trades invalidation for
  predictability and a full-window fill.
- **Composite**: WebKit runs a separate GPU-process compositor over many layers; Rune runs one
  pass over one target and presents it. Equivalent cost class, fewer moving parts.
- **The real delta** is that Rune's five phases are explicit, measurable and can be memoized per
  node, while WebKit's are delegated to code crust does not control. That is a determinism and
  attribution argument, not a GPU one.
