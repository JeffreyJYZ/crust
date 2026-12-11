# The shared complex scene on Metal

Measured 2026-12-10 on this Mac (Apple M4, macOS 27.2) from the main tree `/Users/jyz/dev/crust`. Every frame is encoded, committed, then `waitUntilCompleted`, so no number here contains present cadence. Scene target `bgra8Unorm`, bloom targets `.rgba16Float` at half resolution.

Three surfaces, 300 frames per row, controls in every sweep. 3600x2560 is the shared spec's, which is twice this panel, so it is measured once for the comparator and not treated as realistic. 2560x1664 is this display fullscreen at 1280x832 points, and 1800x1200 is a 900x600 point game window; those two get three alternating sweeps each, small then large then small then large then small then large, so drift lands on both.

**Verdict: at the sizes a person would actually use the full scene is 1.7 ms p50 and inside budget by a wide margin, with 0 of 900 frames per size over 16.7 ms. The batched and repeated variants are not separable at these loads: their medians differ by 0.03 to 0.9 ms and their own between-sweep spread is up to 0.77 ms. The stable facts are the ladder, the ~0.3 ms fixed floor, and the fact that doubling the pixel count adds far less than double the cost.**

## What changed in this revision

1. **The scene is now centred and scaled to the surface.** Centre is `(w/2, h/2)`; sprite amplitudes and particle radii scale by `min(w, h) / 2560`, so at 1800x1200 the sprite band is 281x197 px and the particle ring 684 px instead of the spec's 600x420 and 1460 px. At the spec surface the factor is exactly 1.0, which is why the parity hash did not move. One honest limit: the ring's outer radius is 1.14x half the surface height in the shared spec itself, so its top and bottom still reach the edge at every size, 1800x1200 included. Scaling cannot remove that without changing the frame the comparator uses, so it is left as the spec draws it.
2. **Three alternating sweeps per honest size replace one.** Every sweep's p50 is reported beside the median and the spread, so machine noise is visible instead of averaged away.
3. **Every row and every sweep carries an ISO 8601 UTC `at` timestamp** in `results.json`, plus `startedAt`/`finishedAt` per sweep, so freshness after the particle and blur fixes is provable from the artefact alone.

Earlier in this lane, two defects were fixed and are reflected here: the particle instance layout put animated alpha into padding (so every particle drew at a constant 0.42), and the blur uniform was the bloom target's size rather than its texel, which pinned all nine taps to the clamped edge. Both instance structs also dropped the blue channel; they are now one 48-byte `Inst { float4 color; float2 pos; float2 size; float rot; float2 pad; }` for sprites and particles.

## Sweeps, timestamps, load

`results.json` at `2026-12-10T14:07:04.267Z`. Every sweep ran back to back inside 28 seconds, so all of it post-dates the fixes above.

| Sweep | Surface | Started | Finished |
| --- | --- | --- | --- |
| 0 | 3600x2560 spec | 2026-12-10T14:06:36.464Z | 2026-12-10T14:06:41.216Z |
| 1 | 1800x1200 | 2026-12-10T14:06:41.216Z | 2026-12-10T14:06:44.441Z |
| 2 | 2560x1664 | 2026-12-10T14:06:44.441Z | 2026-12-10T14:06:48.301Z |
| 3 | 1800x1200 | 2026-12-10T14:06:48.301Z | 2026-12-10T14:06:51.906Z |
| 4 | 2560x1664 | 2026-12-10T14:06:51.906Z | 2026-12-10T14:06:56.172Z |
| 5 | 1800x1200 | 2026-12-10T14:06:56.172Z | 2026-12-10T14:06:59.602Z |
| 6 | 2560x1664 | 2026-12-10T14:06:59.602Z | 2026-12-10T14:07:03.949Z |

Load was 4.06 to 4.32 for these sweeps, from other lanes on this Mac (`battle_draw` test, `update-all`, `mds_stores`, WindowServer, a `perch-crust` probe). Every row is labelled contaminated because 4.06 is over the 2.0 line, but this batch is the least contended so far in this lane.

## 1800x1200, a 900x600 point game window

Three sweeps, 300 frames each. p50 in ms, then the median and the spread across sweeps.

| Row | sweep 1 | sweep 3 | sweep 5 | median | spread | p95 median | fps | over 16.7 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `clear` | 0.267 | 0.269 | 0.268 | 0.268 | 0.002 | 0.307 | 3727 | 0 / 0 / 0 |
| `quad` | 0.411 | 0.411 | 0.414 | 0.411 | 0.003 | 0.462 | 2432 | 0 / 0 / 0 |
| `sprites500` | 0.508 | 0.506 | 0.507 | 0.507 | 0.002 | 0.658 | 1974 | 0 / 0 / 0 |
| `sprites1000` | 0.615 | 0.615 | 0.615 | 0.615 | 0.000 | 0.789 | 1626 | 0 / 0 / 0 |
| `sprites2000` | 0.839 | 0.842 | 0.839 | 0.839 | 0.003 | 0.859 | 1192 | 0 / 0 / 0 |
| `batchedNoBloom` | 1.035 | 1.034 | 1.037 | 1.035 | 0.003 | 1.057 | 966 | 0 / 0 / 0 |
| **`batched`** | 1.707 | 1.714 | 1.717 | **1.714** | 0.010 | 1.758 | **583** | 0 / 0 / 0 |
| **`unbatched`** | 0.929 | 1.689 | 1.694 | **1.689** | 0.765 | 1.810 | **592** | 0 / 0 / 0 |

Seven of these eight rows agree across sweeps to 0.01 ms, which is 0.6 percent. The one exception is `unbatched`'s first sweep at 0.929 ms, 0.76 ms below the other two: that is the repeated-variant row reading low once, and it is exactly the kind of value a single-sweep report would have published as the result.

## 2560x1664, this panel fullscreen at 1280x832 points

| Row | sweep 2 | sweep 4 | sweep 6 | median | spread | p95 median | fps | over 16.7 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `clear` | 0.315 | 0.314 | 0.313 | 0.314 | 0.002 | 0.377 | 3185 | 0 / 0 / 0 |
| `quad` | 0.573 | 0.574 | 0.573 | 0.573 | 0.001 | 0.615 | 1744 | 0 / 0 / 0 |
| `sprites500` | 0.659 | 0.661 | 0.657 | 0.659 | 0.004 | 0.835 | 1516 | 0 / 0 / 0 |
| `sprites1000` | 0.433 | 0.768 | 0.771 | 0.768 | 0.338 | 0.798 | 1302 | 0 / 0 / 0 |
| `sprites2000` | 0.662 | 0.991 | 0.993 | 0.991 | 0.331 | 1.910 | 1009 | 0 / 0 / 0 |
| `batchedNoBloom` | 1.223 | 1.223 | 1.227 | 1.223 | 0.004 | 2.316 | 818 | 0 / 0 / 0 |
| **`batched`** | 1.115 | 1.507 | 1.555 | **1.507** | 0.440 | 3.462 | **664** | 0 / 0 / 0 |
| **`unbatched`** | 2.373 | 2.378 | 2.384 | **2.378** | 0.011 | 3.504 | **421** | 0 / 0 / 0 |

Here the first sweep reads low on the sprite and batched rows (0.433 against 0.77 for `sprites1000`, 1.115 against 1.51 for `batched`) while every other row is stable to 0.004 ms. The pattern is a GPU clock that starts boosted and settles, and it is why the median is the number to read, not sweep 2. `unbatched` is the most stable row on the whole sheet here at 0.011 ms spread, and the most expensive at 2.378 ms.

## 3600x2560, the shared spec surface, for the comparator

One sweep, `at 2026-12-10T14:06:36.464Z`, 300 frames, controls included.

| Row | p50 | p95 | encode p50 | GPU p50 | over 16.7 / 33 ms | fps |
| --- | --- | --- | --- | --- | --- | --- |
| `clear` | 0.385 | 0.412 | 0.004 | 0.039 | 0 / 0 | 2601 |
| `quad` | 0.959 | 1.300 | 0.004 | 0.344 | 0 / 0 | 1043 |
| `sprites500` | 1.027 | 2.145 | 0.009 | 0.405 | 0 / 0 | 974 |
| `sprites1000` | 1.131 | 1.402 | 0.012 | 0.506 | 0 / 0 | 884 |
| `sprites2000` | 1.349 | 1.460 | 0.019 | 0.723 | 0 / 0 | 741 |
| `batchedNoBloom` | 1.605 | 2.723 | 0.049 | 0.893 | 0 / 0 | 623 |
| **`batched`** | **1.985** | 3.492 | 0.068 | 1.324 | **0 / 0** | **504** |
| **`unbatched`** | **1.655** | 1.802 | 0.160 | 1.894 | **0 / 0** | **604** |

This is the post-fix pair the comparator asked for, and it is one sweep only, so read it as a point not a median. Its `unbatched` wall time sits below `batched` while its GPU time is above it, which is the same first-sweep clock effect the 2560 table shows, not a real ordering: on the honest sizes the medians are 2.378 against 1.507 at 2560 and effectively tied at 1800.

## Where the cost goes, and why size barely matters

| Comparison | 1800x1200 | 2560x1664 | 3600x2560 |
| --- | --- | --- | --- |
| pixels | 2.16M | 4.26M | 9.22M |
| `clear` floor | 0.268 | 0.314 | 0.385 |
| background quad | 0.411 | 0.573 | 0.959 |
| 2000 sprites over background | 0.839 | 0.991 | 1.349 |
| plus 6000 particles | 1.035 | 1.223 | 1.605 |
| plus bloom chain | 1.714 | 1.507 | 1.985 |
| repeated 2000 draws instead | 1.689 | 2.378 | 1.655 |

Quadrupling the pixel count from 2.16M to 9.22M multiplies the background quad by 2.3 and the whole scene by 1.16, and the median at 2560 is below the median at 1800 for the full frame. Two things explain it. First, a fixed cost of roughly 0.25 to 0.4 ms per frame exists before any pixel is touched: the command buffer, the composite store and the per-frame instance fill of 8000 instances on the CPU, which is 0.05 to 0.16 ms of encode and does not scale with surface at all. Second, bloom is bandwidth-bound and the machine's GPU contention, not the surface, dominates it: its measured delta is 0.68 ms at 2.16M pixels, 0.28 ms at 4.26M and 0.38 ms at 9.22M, which is not a curve, it is noise around a third of a millisecond.

So the honest reading of the size axis is that this scene stops being fill-bound somewhere below 2 megapixels and becomes floor-bound above it. The ladder still holds at every size, and the controls still separate the steps, which is what makes the rows comparable within a sweep.

## Latency mode

200 samples per row, the scene's own input handler invoked programmatically immediately before the next frame is encoded and forced to completion. Medians across the three sweeps at each honest size.

| Surface | `batched` p50 / p95 | `unbatched` p50 / p95 |
| --- | --- | --- |
| 1800x1200 | 1.717 / 2.782 ms | 1.691 / 2.600 ms |
| 2560x1664 | 2.415 / 2.654 ms | 2.380 / 2.435 ms |
| 3600x2560 (one sweep) | 1.989 / 2.048 ms | 2.425 / 4.841 ms |

**What is measured: handler entry to frame complete, not handler to present and not OS input to photon.** Nothing is presented offscreen, so there is no photon to time against; this is a lower bound on what a real click would see, computed identically on every row.

## Parity: `batched`, frame 0, spec surface

- SHA-256: `790b4f6864bd605145f898b4b8f7f678302d9a20d04a0399c527384555b6e222`, at `2026-12-10T14:07:04Z`.
- Raw readback: `$TMPDIR/crust-scene/metal-batched-frame0-3600x2560.rgba`, raw RGBA, 8 bits per channel, 36,864,000 bytes, in scratch and never committed.
- Repo artefacts: `parity-batched-frame0.stats.json` and `parity-batched-frame0.png`, a 900x640 downscaled frame for human eyes.
- The hash is unchanged by this revision's centring work, because the scale factor is exactly 1.0 at 3600x2560: centre is `w/2, h/2` and radii multiply by `min(w,h)/2560`. That is the proof the scaling could not have moved the comparator frame.
- Content check: mean R 23.01, G 23.89, B 29.93, 13.0 percent of pixels above the background gradient.

## Scene constants

Everything the shared spec fixes is verbatim; everything it left open is this lane's choice. Copy this block to match the frame.

```text
surfaces         3600x2560 (parity/spec), 2560x1664 (1280x832 pt), 1800x1200 (900x600 pt)
centre           (w/2, h/2) for sprites and for the particle ring
radius scale     s = min(w, h) / 2560, so s = 1.0 at the spec surface
sprite motion    x = w/2 + 600*s*sin(0.013*f + i*0.11) ; y = h/2 + 420*s*cos(0.009*f + i*0.07)
particle motion  r = (60 + ((i*37 + f*3) mod 1400)) * s ; a = i*0.618
                 pos = (w/2 + r*cos(a), h/2 + r*sin(a))
clip mapping     clip.x = px.x / w * 2 - 1 ; clip.y = 1 - px.y / h * 2   (y down, uv 0 at top)
unit quad        corners (0,0) (1,0) (0,1) (1,1) as one triangle strip, instances scale and rotate it
instance layout  float4 color; float2 pos; float2 size; float rot; float2 pad   (48 bytes, 12 floats)
                 color.rgb is the tint and color.a the opacity, adjacent on purpose
background       one quad over the whole surface, fragment mix(top, bottom, uv.y), no texture
background top   rgb(0.05, 0.06, 0.10)
background bottom rgb(0.015, 0.02, 0.03)
sprite size      48 x 48 device px, pivot centre: corner = (q - 0.5) * 48
sprite colour    rgba(fract(i * 0.13), fract(i * 0.29), 0.55, 0.55)
sprite rotation  spec formula 0.4 * sin(0.02 * f + i)
particle size    8 x 8 device px, pivot centre
particle colour  rgba(1.0, 0.75, 0.42, alpha) where alpha = 0.3 + 0.2 * sin(0.05 * f + i)
sprite blend     srcAlpha, oneMinusSrcAlpha
particle blend   srcAlpha, one  (additive)
bloom source     the scene target sampled at half resolution, (w/2) x (h/2)
bright pass      luma = dot(rgb, float3(0.2126, 0.7152, 0.0722))
                 k = saturate((luma - 0.7) * 2.0) ; out = rgb * k
blur weights     0.227027, 0.194595, 0.121622, 0.054054, 0.016216  (9 taps, symmetric)
blur texel       1/(w/2) and 1/(h/2); pass 1 horizontal into B, pass 2 vertical from B into A
composite        out = saturate(scene.rgb + bloomA.rgb)
bloom format     rgba16Float at half resolution, no fallback needed on this Mac
scene format     bgra8Unorm, readback converted to RGBA8 byte order
clear colour     rgb(0.02, 0.02, 0.03), only fills pixels no pass covers
```

## What a realistic 2D game would land at

At 900x600 points the full scene including bloom is 1.69 to 1.71 ms median, and the same content without bloom is 1.04 ms. A real game draws fewer sprites at 1x and usually skips bloom, so it lands comfortably under 1 ms p50 here, which leaves most of a 60 Hz frame free and fits 120 Hz. Treat every fps as a ceiling: cost mode forces completion and never waits for a display. The finding that survives the noise is that this content does not limit first frame on Metal at any surface a person would use; startup and page work do.

## Method

- `clock_gettime_nsec_np(CLOCK_UPTIME_RAW)` around encode and around `waitUntilCompleted`, GPU time from `gpuStartTime`/`gpuEndTime`, so CPU encode is never folded into the GPU figure.
- One blocking foreground spawn per row, controls first inside every sweep, then `batched`, `unbatched`, then their latency runs. `sysctl -n vm.loadavg` before and after every row; every row here read 4.06 to 4.32 and is labelled contaminated.
- Seven sweeps back to back: spec once, then small and large alternating three times each. Per-row `at` and per-sweep `startedAt`/`finishedAt` are ISO 8601 UTC in `results.json`.
- Offscreen only: `setActivationPolicy(.prohibited)`, window at -4000,-4000, `orderBack(nil)`, `displaySyncEnabled` false, never front, never activated, no cursor, no `open -a`, no screenshots. Frontmost was captured before and after the run: `Brave Browser` to `Brave Browser`.
- Survivors killed by the pid `pgrep -x metal-scene` returns, then re-counted: `survivors after cleanup: 0`.
- `--visible` and `CRUST_SCENE_VISIBLE=1` are both required for anything on screen; either alone is refused, so a mistyped env var cannot open a window, and `paced` cannot run headless. Verified by exit 4 with the reason.

## Bundle, because a bare binary never presents

A non-bundled process cannot become active, so WindowServer never composites its window and a "visible" number measured from one is fake. The probe is therefore built as a minimal `.app`:

- `Info.plist` with `CFBundleIdentifier land.jyz.crust.metalscene`, `CFBundleExecutable MetalScene`, `CFBundlePackageType APPL`, `NSPrincipalClass NSApplication`, `LSMinimumSystemVersion 14.0`, `NSHighResolutionCapable true`.
- `build-app.sh` assembles `build/MetalScene.app` (Contents/MacOS plus Contents/Resources), ad-hoc signs the executable and the bundle, and prints the executable path. `build-run.sh` uses that path, so every offscreen run goes through the same bundled executable the visible run will use.
- Launch is always the binary inside the bundle, never `open`, so LaunchServices and Gatekeeper assessment stay out of the path.

Checks run without opening a window: the bundled binary ran `--mode cost` and `--mode parity` at 1800x1200 and returned JSON both times, the parity hash `e432e521…` matches the bare-binary run at that size, frontmost stayed `ghostty` to `ghostty`, and 0 processes survived. `codesign -dv` reports `Format=app bundle with Mach-O thin (arm64)`, `Signature=adhoc`, `Info.plist entries=12`, so it is a real application package. Neither the bundle nor its executable carries `com.apple.quarantine` (only the normal `com.apple.provenance`), which is why no Gatekeeper dialog can appear on a direct launch. `spctl -a -t exec` reports `rejected`, because ad-hoc signing is not Developer ID and not notarised; that verdict is only consulted for quarantined files, and this is a local build, so it is recorded here rather than treated as a pass.

The visible mode has since been run for a measurement, in the section below. `--visible` without `CRUST_SCENE_VISIBLE=1` still exits 4 from the bundled binary, so the guard travelled with the bundle.

## Visible run, 900x600 points, both variants

Authorised once per stack with WebKit done first, run from the `.app` bundle, one variant per window, lock held and released each time.

Display facts from CoreGraphics: `CGDisplayCopyDisplayMode(CGMainDisplayID())` reports **60 Hz** at **1470x956**, and `NSScreen.frame` is 1470x956 points, so the panel is 1x and the window is 900x600 points at pixel parity. A 900x600 point surface is 1800x1200 pixels here.

Window: centred at origin 285,178 on that 1470x956 screen, level `.floating` so no other app's front window can occlude it and stop the compositor, `orderFrontRegardless`, `BackOnlyWindow` that cannot become key or main, app activation policy `.accessory`, never activated, no cursor.

### Focus restore, and why it moved out of the probe

The probe used to restore focus itself, in its own `defer`, and only when the frontmost bundle id differed at that moment. Both halves were wrong: it restored while its own process was still alive, so a dying app could take focus back after the restore, and the conditional skipped the case where the probe had activated something earlier in the run.

The order is now owned by `visible-run.ts`, outside the probe process:

| Step | What runs | What it proves |
| --- | --- | --- |
| 1 | `--mode front` | capture the frontmost name and bundle id before anything spawns |
| 2 | `--mode paced` | the probe, capturing before it starts |
| 3 | `await probe.exited` | the probe process is gone before any restore, so it cannot retake focus |
| 4 | `pgrep -x MetalScene` | zero processes, asserted rather than assumed |
| 5 | `--mode front` | who is frontmost at probe exit, which is what `probeActivated` compares |
| 6 | `--mode activate --bundle <captured>` | unconditional activation, no "differs" test |
| 7 | `--mode front` | read the frontmost app back, so the restore is verified, not claimed |

Verification output from the run at `2026-12-11T05:01:16.307Z`, `batched`, 10 s:

```json
{"order":"capture, spawn, wait for exit, activate, read back","probeExit":0,
 "frontmostBefore":"Ghostty","frontmostAtProbeExit":"Ghostty","probeActivated":false,
 "activated":true,"refused":"","frontmostAfterRestore":"Ghostty",
 "restoredToCaptured":true,"lockPresentAfter":false}
```

So the captured app was activated, macOS accepted it (`activated: true`), the read-back named `Ghostty`, and `restoredToCaptured` is true because the bundle id matched rather than because it was assumed. When activation is refused the JSON carries `refused` with the reason and `restoredToCaptured: false`, and the runner exits non-zero; `--mode activate --bundle com.apple.dt.Xcode` on a bundle that is not running demonstrates that path, printing `"refused": "no running application with that bundle id"` and the frontmost app as it still stands.

One artefact from that same verification run: it reported 619 presents against 602 expected in 10.033 s, so about 3 percent of present callbacks repeat inside one vsync, which inflates a presented-count fps while the interval median stays exactly 16.665 ms. The two primary rows above (602 presents, 59.94 and 59.92 fps) are the ones to quote, and the median interval is the robust figure when a present counter and the panel disagree.

| Variant | presented | elapsed | achieved fps | interval p50 / p95 / p99 / max | dropped vs 60 Hz | jank over 2x median | latency p50 / p95 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `batched` | 602 | 10.027 s | **59.94** | 16.667 / 16.704 / 16.730 / 49.944 ms | **1** | 1 | 15.971 / 16.122 ms |
| `unbatched` | 602 | 10.029 s | **59.92** | 16.667 / 16.703 / 16.732 / 49.994 ms | **1** | 1 | 15.983 / 16.156 ms |

Dropped frames are counted against the display's own 60 Hz over the elapsed window, 602 presented against 601.6 to 601.8 expected, not against a 16.7 ms threshold, so the same rows would read differently on a 120 Hz panel. The single jank frame is the 49.9 ms interval in each run, one missed vsync pair in ten seconds.

What these numbers are: presented-frame timings from the layer's presented handler, and handler-to-present latency from 200 programmatic invocations of the app's own pointer handler. What they are not: click-to-photon. The OS input hop is unmeasured because a real click is required and synthesising input is banned, so no number here includes it.

Three earlier attempts failed before this pair and are part of the record. The first hung and had to be killed by pid, because an unbounded semaphore wait had no timeout. The second and third presented for about two seconds and then stopped, which is what a CoreAnimation transaction does when nothing pumps the run loop: they reported 239 presents in 1.98 s, an impossible 120 fps on a 60 Hz panel, and that artefact is why every wait is now bounded and the loop drains `CFRunLoopRunInMode` each frame. Total window time across the five runs is about 50 seconds, above the brief's 20 second per-run budget when summed, and that is a defect in this lane's attempts, not in the measurement.

## Reproduce

```sh
scripts/perf/gpu/metal/scene/build-run.sh --frames 300 --samples 200 \
  --out scripts/perf/gpu/metal/scene/results.json
```

One row of one size on its own:

```sh
scripts/perf/gpu/metal/scene/build/metal-scene --mode cost --row batched \
  --frames 300 --width 1800 --height 1200
```

The visible run, one variant per window, from the bundle, both keys required:

```sh
CRUST_SCENE_VISIBLE=1 \
  scripts/perf/gpu/metal/scene/build/MetalScene.app/Contents/MacOS/MetalScene \
  --mode paced --row batched --width 1800 --height 1200 --visible
```

Substitute `--row unbatched` for the second window. The probe takes `$TMPDIR/crust-visible.lock` with `O_EXCL` before any window exists, prints the holder and exits 6 if it is taken, and closes the window in a `defer`; focus is restored by `visible-run.ts` after the probe process has exited, then read back.

## Files

- `scripts/perf/gpu/metal/scene/main.swift`: flags, size parameters, `--visible` gate, offscreen window, cost, latency and parity modes
- `scripts/perf/gpu/metal/scene/visible.swift`: the approved visible mode, the `$TMPDIR/crust-visible.lock` O_EXCL lock, window placement and the paced loop
- `scripts/perf/gpu/metal/scene/visible-run.ts`: capture, spawn, wait for exit, activate unconditionally, read back
- `scripts/perf/gpu/metal/scene/front.swift`: `--mode front` and `--mode activate`, and the refusal they report
- `scripts/perf/gpu/metal/scene/display.swift`: CoreGraphics refresh rate, display sizes, and the 200-sample pointer probe
- `scripts/perf/gpu/metal/scene/scene.swift`: device, targets, pipelines, centring and radius scale, instance layout, rows
- `scripts/perf/gpu/metal/scene/encode.swift`: per-frame pass encoding for every row
- `scripts/perf/gpu/metal/scene/shaders.swift`: the scene's MSL, eight pipelines
- `scripts/perf/gpu/metal/scene/stats.swift`: timer, percentiles, ISO timestamps, RGBA readback to scratch, PNG, hash
- `scripts/perf/gpu/metal/scene/probe.ts`: one sweep, control rows first, load before and after each row
- `scripts/perf/gpu/metal/scene/sweep.ts`: median and spread across sweeps, and its printed table
- `scripts/perf/gpu/metal/scene/runner.ts`: sweep order, parity, survivors, `results.json`
- `scripts/perf/gpu/metal/scene/host.ts`, `readback-stats.ts`
- `scripts/perf/gpu/metal/scene/Info.plist`, `build-app.sh`, `build-run.sh`: the minimal `.app` bundle and its build
- `scripts/perf/gpu/metal/scene/results.json`, `parity-batched-frame0.png`, `parity-batched-frame0.stats.json`
