# Lane P: the visible 60 Hz run on WebKit, from a bundled app

Status: **presented and measured.** A bundled build of the probe app put a 900x600 point window on
this screen, the page timed itself for ten seconds, and the row came back through the bridge. This is
the first WebKit number in this series that is a presented-frame measurement rather than a forced
completion or an occluded webview.

## Headline numbers

| row | value |
|---|---|
| frames / seconds | **536 / 10.002 s** |
| achieved fps | **53.6** (ceiling, see caveat below) |
| interval p50 / p95 / p99 / max | **19 / 20 / 20 / 44 ms** |
| dropped frames vs 60 Hz | **3** of 535 intervals |
| jank (interval > 2x median) | **1** |
| handler-to-frame latency p50 / p95 / max | **19 / 20 / 43 ms** over 200 samples |
| WindowServer windows above ours | `-1` at 1.2 s (not listed yet), **1.00 uncovered** at 2.6 s and 5.0 s |
| frontmost before → during → after | `System Settings` → `System Settings` → `System Settings` |
| visible time | 13.0 s total, inside the 20 s cap |
| load | 11.73 → 10.40, contaminated |
| survivors | none; lock released |

## What presented

The WindowServer's own front-to-back list is the proof, not AppKit's bit: at 2.6 s and 5.0 s **no
normal-layer window of any other process was above the probe's window** (uncovered fraction 1.00 of
the display above it). The page reported `visibilityState: visible`, and 536 frames were produced in
10.002 s.

The window was ordered front with `orderFrontRegardless` and was **not activated**: the app is
unbundled-free but still launched directly, and `frontmost` never became the probe — it stayed
`System Settings` throughout, so the capture-and-restore path had nothing to restore. That is a
fronted window in the stacking sense, not a focus-taking one; say it that way rather than claiming
"focus taken".

## Caveats, all measured

- **53.6 fps is not 60.** The interval p50 is 19 ms, not 16.7, and p95/p99 are 20 ms, so the run
  presented at about 53.6 Hz on this machine under load 11.7. The dropped count against 60 Hz is only
  3, which is what a uniformly slow cadence looks like: the frames are evenly spaced, just not at
  60. Do not read the fps as "60 Hz minus three".
- **Latency is handler entry to the start of the next frame**, not to a composed photon: the press is
  dispatched at the end of one callback and the next callback's first line is the other end. The OS
  event hop is **unmeasured**, recorded as `osHop: "unmeasured"`, and click-to-photon is not
  estimated.
- **Load was 11.73 at the start**, so the absolute cadence carries the machine state.
- **Reported window origin is (0, 956)** on a 1470x956 display, i.e. the app placed its window at the
  bottom edge, yet WindowServer listed it with nothing above. Worth a second look before anyone
  compares this cadence against a centred window.
- Bundled, ad-hoc signed, launched by path (`Contents/MacOS/crust-app`), never `open`.

## What it took, and what was wrong before

- **An unbundled `bun` process cannot present.** Its window is `isVisible` true, has a
  `windowNumber`, but never enters WindowServer's list and never gains AppKit's visible bit, so
  earlier attempts could only ever measure a throttled webview. That is recorded in this file's
  previous revision and is the reason the bundled route exists.
- **A document anywhere but `/` never reached the bridge.** Loading `/scene/frame.html` served 200
  with the right MIME type, but no page script ever ran: the bridge is injected for the document
  route, and a subpath document silently got none. The visible build therefore uses its own assets
  root (`build.assets: "visible"`) whose `index.html` *is* the scene page, copied from `public/scene`
  at build time so there is one source of truth.
- **The bridge must be awaited.** `window.crust.invoke` rejects before `window.crust.ready` settles,
  and the injection lands after page scripts start. The page waits for both with a bounded retry, and
  a scene that fails to build posts its own diagnostic row instead of going silent.
- Config is a separate file, `crust.visible.config.ts`, built with `--config`: the environment is not
  a reliable channel into a baked config, and a window spec should be auditable in one diff.

## Re-run attempt: the centred, floating window did not take

The previous 53.6 fps was correctly called suspect. A re-run was attempted with the Metal recipe:
centre at (285,178), floating level, a window that cannot become key or main, `orderFrontRegardless`,
never activating.

**The shaping code works; the app path that should call it did not.** Validated standalone against a
shim window: `shape_window()` returns true, `frame` is `{"x":285,"y":178,"width":900,"height":600}`
and `level` is `3`. Inside the bundled app the `perf.shape` command came back empty, the row carries
no frame or level, and the page still reports `origin [0, 956]`, i.e. the window was never moved. So
this run is **not** the corrected configuration and its cadence stays suspect.

**What the re-run did measure**, with the window as the app placed it:

| row | value |
|---|---|
| frames / seconds | 551 / 10.003 s |
| achieved fps | 55.08 |
| interval p50 / p95 / p99 / max | **18 / 19 / 28 / 36 ms** |
| dropped vs 60 Hz | 12 as the page counts it; **49** against the measured refresh (600 expected − 551) |
| jank (>2x median) | 0 |
| latency p50 / p95 / max | 18 / 22 / 35 ms (handler to next frame start) |
| display refresh, CoreGraphics | **60.000 Hz** |
| WindowServer uncovered above | 1.00 at one sample, `-1` (window not listed) at the other two |
| frontmost | `ghostty` → `System Settings` → restored `ghostty` |
| visible time | 14.6 s, inside the cap; lock released; no survivors |
| load | 15.67 → 19.43, contaminated |

Two things are not explained away: the window appears in WindowServer's list only intermittently
while producing frames, and "dropped" differs by 37 depending on whether it is counted from a 60 Hz
assumption or from the measured refresh. Both point at presentation that is not continuous, which is
why this run is not offered as the 60 Hz answer.

**What would fix it**: apply the shaping through crust's own window API from the backend rather than
through `NSApp.windows` inside the bundled runtime, which returned nothing, then re-run this same
harness. The C, the harness, the lock, the 20 s cap, the `finally` and the refresh computation are
already in place and produced the numbers above.

## Final run: shaping verified through the window plugin

The window-state frame memory was removed from the equation with a fresh `CRUST_DATA_DIR` per run, the
shaping moved to the `window` plugin after three presented frames, every invoke's `ok` is checked, and
the run refuses unless the read-back matches. It passed:

| read-back | value |
|---|---|
| position | **x 285, y 178**  (`ok: true`) |
| size | **900 x 632** frame points (`ok: true`) — 900x600 of content plus the 32 point title bar |
| always on top | **true** (`ok: true`) |

The title bar is why the frame is 632: crust creates a titled window, and `getSize` answers the frame,
not the content. The page's viewport is the content, so the check compares the frame before and after
shaping (unchanged) and the content from `innerWidth`/`innerHeight`.

| row | value |
|---|---|
| frames / seconds | 549 / 10.013 s |
| achieved fps | **54.83** |
| interval p50 / p95 / p99 / max | **18 / 19 / 19 / 37 ms** |
| dropped vs measured refresh | **52** (601 expected at 60.000 Hz − 549 presented) |
| dropped as the page counts it | 2 |
| jank (>2x median) | 1 |
| latency p50 / p95 / max | **18 / 19 / 37 ms** over 200 samples (handler to next frame start) |
| display refresh, CoreGraphics | **60.000 Hz** |
| WindowServer uncovered above | 0.00, 0.00, 0.00 |
| frontmost | ghostty -> System Settings -> **restored ghostty** |
| visible time | 12.0 s, lock released, no survivors |
| load | 6.66 -> 6.03, contaminated |

**What the numbers say.** With the window verified at (285,178) and floating, the frame cadence is
18 ms p50 (19 at p95 and p99, 37 at max) and 549 frames in 10.013 s. Against the measured 60.000 Hz
refresh that is 52 unfilled refresh slots, which is 54.83 fps, not 60. So centring and floating did
not turn this into a 60 Hz measurement on this run: the scene is missing roughly one vsync in eleven.

**Two honest caveats.** The WindowServer "uncovered above" check now reads 0.00 at every sample: it
matches our window at the floating level and then counts every normal or higher window listed before
it, so it can no longer tell a covered window from a floating one. And the page's own
`window.screenX/screenY` still reports (0,956), which is where the window was before shaping; the
plugin read-back above is the reliable frame, and the page-level origin is not.

## Second attempt, kept as history

Shaping was re-done through the framework instead of AppKit: the page invokes
`window.setPosition {x:285, y:178}` (AppKit frame coordinates, computed from `screen` and the
900x600 size), then `window.setAlwaysOnTop {alwaysOnTop:true}`, then reads back `getPosition` and
`getSize`, all through the `window` plugin with `window:*` granted. No AppKit call, no backend
command.

**The window still reports `origin [0, 956]`**, and the row carries no shaping record, so the move did
not land. Achieved numbers from that run, with the window as the app placed it:

| row | value |
|---|---|
| frames / seconds | 554 / 10.015 s |
| achieved fps | 55.32 |
| interval p50 / p95 / p99 / max | 18 / 19 / 26 / 58 ms |
| dropped vs measured refresh | **47** (601 expected at 60.000 Hz − 554 presented); page counted 12 |
| jank (>2x median) | 2 |
| latency p50 / p95 / max | 18 / 20 ms (handler to next frame start) |
| display refresh, CoreGraphics | 60.000 Hz |
| WindowServer uncovered above | `-1` at 1.2 s, 1.00 at 2.6 s and 5.0 s |
| frontmost | `ghostty` → `System Settings` → restored `ghostty` |
| visible time | 13.9 s; lock released; no survivors |
| load | 19.83 → 21.85, contaminated |

So both shaping routes failed the same way: the commands answer, the window does not move. The most
likely cause is crust's own window-state persistence restoring the remembered frame over a
page-driven `setPosition` (the plugin exists to restore a saved frame on show), or the `window` plugin
answering `not-implemented` for `setPosition` on this build, which the chain currently ignores because
it never checks `ok`. The next step is to check the invoke result instead of assuming success, and to
set the position after the first presented frame if persistence is what overwrites it. Until the frame
is verified at (285,178) with a floating level, no cadence from this harness should be called 60 Hz.

## Focus hand-back: ordering and verification

The old `finally` read `frontmost()` right after `kill(pid)` and restored only if it differed, so the
dying app could take focus back after the restore and the race decided the result. Both visible paths
now use the shared harness helper in a fixed order:

1. `kill(pid)` for every recorded probe pid.
2. Bounded wait for the process to leave the process table: `waitFor(() => alive(pid) ? undefined : true, 3000, "probe exit")` from `scripts/harness/wait.ts` (10 ms polls, hard 3 s deadline). A survivor is reported in `processGate`, never waited on further.
3. `releaseLock()`.
4. Restore **unconditionally** when the probe ever activated, through `restoreFocusVerified(frontSaved)` from `scripts/harness/focus.ts`: `open -a` then a bounded read-back of the frontmost app, instead of claiming a restore it never got. The captured value is the whole `Frontmost` record, so its fullscreen flag travels with it.
5. Read the frontmost app back once for the report.

Verification from the run after the fix:

```text
visible-built: focus captured ghostty, restored true to ghostty, now frontmost ghostty, probe exited true
```

`exited true` means the bounded wait saw the pid gone before the restore, so nothing was left alive to
steal focus back. `restored true to ghostty` is the helper's own read-back, and `now frontmost ghostty`
is a separate read after it. The lock guard was exercised on the way in too: an earlier invocation
refused with "`crust-visible.lock` exists, one visible probe at a time" while another holder had it,
then proceeded once it was free.

`visible.ts` (the unbundled path) uses the same order, with the restore gated on `FRONT` because that
path never activates, and `visible-lock.ts`'s `restoreFront` now delegates to `restoreFocusVerified`
instead of shelling `osascript` itself.

Numbers from that same run: 572 frames / 10.0 s (57.15 fps), intervals p50 17 / p95 18 / p99 20 /
max 34 ms, dropped 29 against 60.000 Hz, jank 0, latency 17 / 18 ms, load 6.89 -> 6.46.

## Reproduce

```sh
# 1. build the visible variant (its own assets root and window)
bun run src/cli/index.ts build --dir examples/perf-probe --config crust.visible.config.ts

# 2. one visible run: lock, 20 s cap, kill by pid, frontmost capture and restore
CRUST_SCENE_VISIBLE=1 bun scripts/perf/scene/webkit/visible-built.ts
```

The harness launches `examples/perf-probe/dist/Perf probe visible.app/Contents/MacOS/crust-app`
directly, passes `CRUST_PERF_OUT` to a scratch path, samples the WindowServer stacking order three
times while the window lives, and waits for the app to quit itself after posting.

## Files

- `examples/perf-probe/crust.visible.config.ts`, `examples/perf-probe/crust.config.ts`
- `examples/perf-probe/public/scene/scene-present.js`, `scene-driver.js`, `frame.html`
- `scripts/perf/scene/webkit/visible-built.ts`, `visible-lock.ts`, `occlusion.ts`, `occlusion.c`
- `docs/reviews/perf/webkit-visible-60hz.json` — `row` populated, stacking samples, frontmost, load
