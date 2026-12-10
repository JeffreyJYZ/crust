# Lane D: attribute crust's runtime frame cost

Owner question: crust apps should feel as smooth as a GPU-native framework (Rune/GPUI). Today the
probe scene runs at frame p50 22-24 ms, p95 26 ms (`docs/reviews/perf/01-baseline.md`). Before any
renderer rewrite is discussed, attribute that 22 ms. Which part is page JavaScript, which is canvas
raster on the WebContent process, and which is the webview's fixed per-frame cost that no app code
can remove?

## Deliverables, write the report FIRST

- `docs/reviews/perf/44-crust-frame-attribution.md`
- New scene files under `examples/perf-probe/public/`, and any sampler under
  `scripts/perf/frame/`. Nothing else.

## Method

Reuse the existing harness (`scripts/perf/measure.ts`, `scripts/perf/in-process.ts`,
`scripts/perf/conditions.ts`, `scripts/perf/compare.ts`) and the existing probe app. Do not rewrite
the harness; add scenes.

Scenes, same window size and scale as the baseline, three 3000 ms windows each, interleaved per
round:

- `static`: no animation at all. The rAF ceiling for this display and window size.
- `transform`: 200 absolutely positioned divs animating `transform` and `opacity` from rAF. This is
  the compositor-friendly path: no layout, no raster, only layer transforms.
- `canvas2d`: the baseline workload, 200 rects repainted on a 2D canvas each tick.
- `webgl`: the same 200 rects through a WebGL canvas, one draw call per tick.

Per scene report: frame interval p50/p95, frames drawn, long tasks over 50 ms, and CPU time per
second for the WebContent process and the WebKit GPU process, so the report can say which process
pays. If the harness already samples a process, use it; otherwise sample the two pids with
`top -l 2 -pid <pid> -stats cpu` and label those rows `sampled`, never `measured`.

## No activation, and this is not optional

The owner is at the machine. Use a window ordered back at negative coordinates, which the earlier
record shows starts the frame clock without taking focus (`03-renderer.md` occlusion scaffolding).
Never `open -a`, never `activate`, never order the window front. Never move the cursor. Capture the
frontmost app before the run and confirm it is unchanged after it; report both names. If a scene
cannot get a frame clock without focus, remove that scene and name the reason rather than taking
the screen.

Bound every launch with a timeout, kill every process by recorded pid in a `finally`, and assert
zero remain.

## Report contents

- The four scenes, with numbers and the load before and after each round from
  `sysctl -n vm.loadavg`; this host is busy from another project, so pair-arm interleaving matters
  more than absolute figures
- The attribution paragraph: the share of the 22 ms that is app code, the share that is raster, the
  share that is the webview's fixed per-frame cost, and which process holds it
- What a crust app can reach without any renderer change, per scene class
- The reproduce command

## Rules

- One tree, no worktree. No commit, no push: report only.
- `rg`, never `grep`; `fd`, never `find`; explicit paths only.
- Never run the full test suite; it launches GUI children.
- DO NOT WASTE TURNS: do as much as possible in one turn, batch every independent call.
- Every file under 200 lines.