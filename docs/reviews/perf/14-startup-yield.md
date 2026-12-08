# Startup: yielding the plugin mount

Measured 2026-12-08 in the worktree `~/dev/worktrees/crust/startup-yield`, branch
`perf/startup-yield`, on top of `origin/main` (`8392c545`), following
`13-startup-navfirst.md`.

## The change

The bridge serves the document on the same thread the plugin mount runs on, so the mount
now hands that thread back between builds instead of holding it to the end.

- `mountNativePlugins` yields once before the first build, once before the
  registration loop, and passes a real yield hook into `nativePlugins`.
- `nativePlugins` takes an optional `YieldBetween` (default: no-op, so a plain test or
  tool call builds exactly as before) and yields between its stages: after the feature
  plugins, after shell and sidecar, after the data plugins, and after the platform arm.
- `runMounts` yields between mounts, not after the last one, so `ready` never waits on
  a turn this loop added.

The yield is two check-phase turns. Measured on Bun 1.4.4: one `setImmediate` never
reached the poll phase that answers a queued HTTP request (0 of 5 runs), two did (5 of
5), at 0.06 ms against 1.26 ms for `setTimeout(0)`.

`ready` is unchanged: it is emitted after every mount returns. No catch was added
anywhere, so a plugin factory that throws still rejects the launch with its own reason;
`runtime-plugins-mount.test.ts` pins a throw raised after a stage turn.

## Paired measurement

`bun scripts/perf/startup-app.ts measure --label startup-yield-ab<arm>-<n>`, the real
`startApp` fixture whose window sits on a Space no display shows and is never activated.
Load was read before every run; every sample is under 2.0 (1.31 to 1.78) and none is
contaminated. Ten pairs, alternating which arm runs first, samples committed beside this
file.

| Arm | nav p50 | nav p95 | first frame p50 | first frame p95 |
|---|---:|---:|---:|---:|
| A, plain mount | 467.2 | 500.0 | 483.2 | 515.0 |
| B, chunked mount | 471.2 | 476.2 | 476.2 | 489.2 |

Paired per-pair deltas of first frame (B minus A): -25.8, -3.3, -11.1, -4.0, -14.4,
-18.4, +4.8, +3.0, -2.3, +6.9. Mean -6.5 ms, sd 10.7, t about 1.9.

**Verdict: no first-frame change separable from noise.** The mean leans 6.5 ms toward the
chunked arm, but it does not clear the spread, and the mechanism below predicts no change
at all, so it is not claimed as a win. The mount itself is 10 ms without the yields and
11 ms with them (three runs each, temporary marks): the chunking costs about 1 ms.

## Why the overlap does not happen at this mount size

One run, temporary marks: the window is created and `loadRequest` issued at about 322 ms,
the mount runs 323 to 333, `ready` and the pump start at about 348, the bridge handles the
document request at 427, the page script runs at 467, first frame at 483.

So the document request is issued roughly 90 ms after the AppKit run loop starts
pumping, and the run loop only starts after `ready`, which is after the mount. The mount
is 10 ms, so it ends long before there is a request to block.

A synthetic 400 ms mount makes the mechanism visible (single probe runs, temporary
instrumentation, load contaminated; the ordering is the evidence, not the milliseconds):

| Mount | Run loop | Yields | Document served | First frame |
|---|---|---|---|---:|
| 400 ms, one block | not pumping | none | 896, after the mount ended at 799 | 955 |
| 400 ms, 50 ms chunks | not pumping | per chunk | 841, after the mount ended at 745 | 900 |
| 400 ms, 50 ms chunks | pumping | per chunk | 501, during the mount (322 to 771) | 790 |
| 400 ms, 50 ms chunks | pumping | final helper | page nav at 700, during the mount (363 to 807) | 838 |

Yields alone are inert: without the run loop the document still waits for the mount to
end. With the run loop pumping, the document is served mid-mount and the first frame
comes about 110 to 160 ms earlier at that mount size. The run loop is the gate.

## What is not changed

- The pump still starts after `ready`. Starting it around the mount was measured at
  mount 10 -> 27 ms with first frame inside noise, a net loss at the current mount size.
- Recommendation only: if a mount ever grows past roughly 90 ms, start the pump before
  the mounts. The chunking here is already the shape that makes that safe.

## Gates

- `bun check`: PASS, no type errors in 1,764 files.
- `bun run check:lines`: PASS.
- Targeted tests, none starting AppKit (16 files: `app-mount`, `runtime-plugins-mount`,
  `app-run`, `runtime-extensions`, `plugins-mount`, `runtime-non-darwin`,
  `runtime-dialog`, `runtime-plugins`, `runtime-plugins-fs-scope`,
  `runtime-plugins-i18n-scope`, `runtime-plugins-linux`, `runtime-plugins-windows`,
  `runtime-plugins-env`, `runtime-adapters-other`, `runtime-adapters-notify`,
  `runtime-sidecar-env`): 75 pass, 0 fail.
- Not run, the owner is at the machine: the full suite and every e2e.
