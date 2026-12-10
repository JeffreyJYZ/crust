# Lane B: minimal GPU-native window first-frame

Owner question: could a Rune/GPUI-class, GPU-rendered crust reach the 10 ms objective? The decisive
fact is how fast a GPU-native window can present its first frame on this Mac. Measure the ceiling
with the smallest real Metal pipeline, not with an app framework.

## Deliverables, write the report FIRST

- `docs/reviews/perf/42-metal-first-frame.md` (write it early, refine as numbers arrive)
- `scripts/perf/gpu/metal/` containing the Swift source, a build+run shell script, and the runner

## Method

Three rows, each a separate run of the same binary, 20+ launches per row, interleaved per round:

1. `--device`: `MTLCreateSystemDefaultDevice()` and `newCommandQueue()` only, print stamps, exit
2. `--present`: plus an `NSWindow` (offscreen, negative coordinates) with a `CAMetalLayer`
   (device, pixelFormat `.bgra8Unorm`, framebufferOnly true), one `nextDrawable`, a clear pass,
   `commit`, `waitUntilScheduled`, print stamps, exit
3. `--pipeline`: row 2 plus `makeLibrary(source:options:)` from a tiny MSL string and
   `makeRenderPipelineState`, because runtime shader compilation is what a framework actually pays
   before its first frame

Time with `clock_gettime_nsec_np(CLOCK_UPTIME_RAW)`:
- at the first line of `main`
- when the drawable is acquired
- when the first frame is scheduled or presented

The runner reports p50/p95 for exec to main and main to present per row, plus the pipeline build
cost on its own.

## Offscreen is mandatory

- `NSApp.setActivationPolicy(.prohibited)`, `orderBack(nil)`, never `makeKeyAndOrderFront`, never
  `activate`, never `open -a`, never `osascript`. The owner is at the machine and a window over his
  work is the defect.
- If a drawable or a present cannot be achieved without ordering the window front, that is a
  finding: report the refusal with its error and do not order it front. Use an obscuring or
  offscreen surface only if it needs no activation.

## Report contents

- p50/p95 per row with launch count
- Separate pipeline build cost (MSL compile plus pipeline state)
- Load before and after each round from `sysctl -n vm.loadavg`, and `ps -Ao pcpu,args -r | head -3`
  once at the start; this host is busy from another project, so label rounds over load 2
- The reproduce command
- One line: what the GPU-native ceiling is on this Mac against the 536-568 ms WebKit floor

## Rules

- One tree, no worktree. No commit, no push: report only.
- `rg`, never `grep`; `fd`, never `find`; never run either from `/`, `~` or the repo root.
- Never run the full test suite; it launches GUI children.
- Only write under `scripts/perf/gpu/metal/` and your report path.
- DO NOT WASTE TURNS: do as much as possible in one turn, batch every independent call, chain
  dependent steps, never yield between them.
- Every file under 200 lines.