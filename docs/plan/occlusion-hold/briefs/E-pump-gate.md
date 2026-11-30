# Brief — the `-1` pump branch services no AppKit events (real defect)

Repo to fix: `/Users/jyz/dev/worktrees/crust/merge-main`, branch `fix/occlusion-hold`.
One tree, no worktree. This is a real defect with a pinpointed cause; confirm it, then fix it.

## The claim to confirm (from a report against 0.2.28)

```
50_app.c:134   shim_window_occluded(win) retested per window → anyPainting
50_app.c:136   return anyPainting || !anyWindow
50_app.c:151   if (!shim_any_window_painting(app)) result = -1
pump.ts:76     status === -1 → interval 100 ms, and the tick returns without dequeuing
```

`shim_window_occluded` reads `NSWindowOcclusionStateVisible`, whose bit 2 is the **composited** bit. A window
that is ordered front but never activated reads `8192` — visible bit set, composited bit clear (this repo's own
`CHANGELOG.md` records 8192 for exactly that state). So a *visible but never composited* window reads as
occluded, the pump takes the `-1` branch at 100 ms, and that branch skips
`nextEventMatchingMask:` entirely — so no AppKit event is dequeued, including the Dock's responsiveness ping,
while the bridge keeps answering on the same thread.

Two questions are being conflated there: "nothing needs painting" and "nothing needs servicing".

Corroboration we already hold, so treat it as consistent rather than fresh: an earlier lane measured a
~100 ms pump cadence for an off-active-Space window and a 16 ms cadence when nothing was in the way, and a
separate `sample` of a healthy ticking pump sat 98 % in `kevent64` — which is exactly what a loop that wakes
every 100 ms and services nothing looks like.

## Step 1 — confirm, do not assume

Read `src/platform/darwin/shim/50_app.c` around `shim_window_occluded` / `shim_any_window_painting` /
`shim_pump` (roughly `:110-175`) and `src/platform/darwin/pump.ts`. Quote the exact lines that:

- read the occlusion state and decide "occluded";
- define what a `-1` status makes the pump do, including whether the tick dequeues at all;
- call `nextEventMatchingMask:` and with what timeout, and what path reaches it versus not.

Then state plainly which of these is true:
1. the `-1` branch genuinely never services events, so a never-composited visible window freezes its UI while JS
   stays fast — the reported defect;
2. the `-1` branch still services events but at a different cadence — the report overstates;
3. something else gates it.

`CRUST_PUMP_STATS=1` prints `tps=` on the next 120-tick boundary (`pump.ts`), so a run with a never-activated
visible window should read ≈10 tps if the gate opens and ≈50 tps if it does not. If you can get that number
**without taking the owner's screen**, do it: `probe-run -c`, `activation: "none"`, never `open -a`, 15 s budget,
kill the child yourself, count processes before and after. If it cannot be done without fronting the app, skip
the measurement and say INCONCLUSIVE — do not steal focus, and do not ask the owner to launch anything.

## Step 2 — fix, and keep the optimisation's actual purpose

The `-1` backoff exists to save work when nothing needs painting. That intent is legitimate; the fault is that it
stops servicing events as well. So:

- The pump must dequeue and dispatch AppKit events on **every** tick, including when nothing needs painting.
  A non-blocking dequeue (zero timeout) is the shape to look for; if the fast path already uses a zero timeout,
  the slow path must too.
- Keep the *cadence* saving if it is genuinely useful, but only for the paint work. Never let "no window is
  compositing" mean "do not run the event loop".
- Prefer deciding "is there anything to paint" from something that does not read as occluded when the app merely
  never activated. If a cheaper, correct signal exists, use it and say why; otherwise drop the gate and keep the
  unconditional 16 ms service.
- Do not change `window.capture`, `prime`, or the `testing.hold` work already on this branch.

Reference: look for how another project runs the AppKit pump against a foreign run loop — a local clone under
`~/dev` or an upstream repo — and follow it. Name the project and file in your report.

## Step 3 — prove it

A test that fails before the fix and passes after, hermetic if possible:

- a fake platform whose "nothing is painting" status is `-1`, asserting the tick still calls the dequeue path;
- or a C-level assertion that `shim_pump` services events on the `-1` path.
If the honest proof needs a real window, say which assertion can only be shown on device and which stand in for it.

Then `bun check`, `bun test` on the darwin files you touch, `bun run check:lines`, `bun run e2e:occlusion`
(the existing hold e2e must stay 42/42 — it uses `activation: "none"`, which is the very case this gate broke).

## Rules

- `rg` not `grep`/`find`, scoped paths. No `sed`, no ad-hoc `python3`.
- `bun fmt` on your paths only.
- Every file ≤200 lines; `check:lines` is the gate. Comments that record a measured reason stay.
- Own `src/platform/darwin/**` only. `src/platform/windows/**` and `.github/workflows/ci.yml` belong to another
  lane right now; `src/plugins/testing*` and `scripts/occlusion/**` are done.
- No commit, no push, no CI watch. Write `docs/plan/occlusion-hold/pump-gate.md` and reply with 8 lines.
