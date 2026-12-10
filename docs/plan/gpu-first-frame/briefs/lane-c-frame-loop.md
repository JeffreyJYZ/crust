# Lane C, second half: what a GPU-native frame costs at runtime

The owner's question is runtime smoothness, not launch. The first report (`43-gpu-framework-cost.md`)
answered launch; this one answers what happens per frame once the app is running.

## Deliverable, write it first

- `docs/reviews/perf/45-gpu-frame-loop.md`

## Read only, same sources as before

- `~/dev/experiments/rune` and the GPUI source it resolves to (`~/.cargo/registry` or vendored)
- For the comparison column: `docs/reviews/perf/01-baseline.md`, `03-renderer.md`, and crust's own
  `scripts/perf/**` for how its frame numbers are taken

## Questions, answered from source with file:line

1. Per frame, what does a GPUI window actually do? Where does it sit on the spectrum from
   redraw-everything to damage-region-only, and what is cached between frames: element tree, text
   layout, glyph atlas, draw batches, GPU buffers?
2. Which thread pays: main/app thread, GPUI's renderer thread, or the GPU. What is the handoff and
   is there a present/vsync policy (double or triple buffer, `CAMetalLayer` display sync)?
3. For a scene of 200 animated rectangles plus 60 rows of text, what work is per frame and what is
   one-off? Name the mechanisms, not a guess: which caches exist, what invalidates them, whether
   animating a rectangle's transform or opacity triggers text re-shaping or a batch rebuild.
4. Full-window redraw cost: at 1800x1280 with scale 2 (9.2 megapixels), what does one clear plus one
   quad pass cost on this class of GPU, and is that visible at 60 or 120 Hz? Use only numbers that
   exist in the sources; otherwise say unknown and show the arithmetic separately, labelled.
5. Text: does Rune/GPUI shape text per frame or cache shaped glyphs, and does scrolling text-heavy
   content invalidate layout? Compare with the WebKit path crust pays, naming which of layout,
   paint and composite is skipped by the GPU renderer.

## Report contents

- A per-frame table: step, who pays it, cached or per-frame, evidence (file:line)
- The single biggest per-frame difference between the two architectures, in one sentence
- What this implies for a crust app at 60 and at 120 Hz, and what it does not imply
- Anything that contradicts the premise that a GPU renderer is automatically smoother

## Rules

- Read-only outside the report path. No build, no cargo, no bun install, no launching apps.
- `rg`, never `grep`; `fd`, never `find`; explicit paths only, never from `/` or `~`.
- Every file under 200 lines. No commit, no push.