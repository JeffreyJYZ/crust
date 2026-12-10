# Lane A: bare AppKit window first-frame

Owner question: crust's recorded floor is 536-568 ms to first frame for a bare AppKit window plus a
stock WKWebView (`docs/reviews/perf/10-startup-bare.md`). How much of that floor is the window, and
how much is the webview's content pipeline? Nothing can answer this until window-only is measured.

## Deliverables, write the report FIRST

- `docs/reviews/perf/41-appkit-first-frame.md` (write it early, refine it as numbers arrive)
- `scripts/perf/gpu/appkit/` containing the Swift source, a build+run shell script, and the runner

## Method

- One Swift file, compiled with `swiftc -O`, no Xcode project.
- Offscreen, never activated:
  - `NSApp.setActivationPolicy(.prohibited)`
  - `NSWindow(contentRect: NSRect(x: -12000, y: -12000, width: 900, height: 600), styleMask: [.borderless], backing: .buffered, defer: false)`
  - `window.orderBack(nil)`
  - never `makeKeyAndOrderFront`, never `activate`, never `open -a`, never `osascript`
- Two modes:
  - `--window-only`: create the window, do not draw, print timestamps, exit
  - `--draw`: a view or layer with one solid fill, force one display pass (for example `window.display()` or `CATransaction.flush()` then a run-loop turn), print timestamps, exit
- Child prints monotonic stamps with `clock_gettime_nsec_np(CLOCK_UPTIME_RAW)`:
  1. first line of `main`
  2. first draw or display completed
- Parent runner spawns the binary 20+ times per mode, records its own spawn instant, and reports
  p50/p95 for three spans: exec to main (macOS launch + dyld), main to frame (app work), exec to
  frame (what a user waits for).
- Interleave the two modes per round. Record `sysctl -n vm.loadavg` before and after each round and
  `ps -Ao pcpu,args -r | head -3` once at the start. This host is busy from another project right
  now, so label a round contaminated when its load is above 2, and still report the numbers.
- Kill every spawned process by recorded PID, and assert zero remain by process name when the run
  ends.

## Report contents

- The three spans per mode, p50 and p95, with launch count and load readings
- The exact command a reader runs to reproduce
- Any mode that could not paint offscreen, with the evidence, rather than an invented workaround
- One line: what this says about the 536-568 ms floor

## Rules

- One tree, no worktree. No commit, no push: report only.
- `rg`, never `grep`; `fd`, never `find`; never run either from `/`, `~` or the repo root.
- Never run the full test suite; it launches GUI children.
- Never scan or edit a file outside `scripts/perf/gpu/` and `docs/reviews/perf/41-appkit-first-frame.md`.
- DO NOT WASTE TURNS: do as much as possible in one turn, batch every independent call, chain
  dependent steps, never yield between them.
- Every file under 200 lines.