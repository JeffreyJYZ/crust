# Startup: the floor that finishes its launch

Measured 2026-12-09 in the worktree `~/dev/worktrees/crust/startup-floorlaunch`, branch
`fix/floor-finishes-launch`, on `origin/main` (`152a8f2d`).

The startup budget measures crust's overhead over a bare AppKit floor. That floor ordered its
window front after `NSApplicationLoad` alone: no `-finishLaunching` and no main menu. Every real
app is past both when its first window appears, and `15-startup-finish.md` measured the pair at
10 to 13 ms for the first call plus about 1.4 ms for the second. Part of the reported overhead was
therefore work crust must do and the floor skipped.

## The new arm

`startup-bare.c` gains flag 32: before `orderFront:`, call `-finishLaunching` and install a
minimal main menu (app menu with Quit, Edit menu with Copy and Paste), in crust's own order from
`src/platform/darwin/appkit.ts` (finish, bar, raise). The arm is `bare-launch` in
`startup-bare-arms.ts`. It keeps the old floor's page, bridge and first-paint definition, and
`bare-inline` is untouched, so the two arms are one flag apart. The activation policy stays the
old floor's accessory value, so the pair differs only by the launch flag; `bare-activation` is the
existing control for crust's regular policy.

The launch code lives in `startup-bare-launch.c`, concatenated after `startup-bare.c` into one
TinyCC unit by `startup-bare-native.ts`, because each file is capped at 200 lines.

`startup-bare.ts measure` gains `--capture` (copy the window server's composited pixels through
the existing `startup-first-show-capture.c`) and `--styled` (load the styled first-show page, so a
white capture is a failure). Both run after the first-rAF mark, so they never touch `totalMs`.

A capture right at the rAF reads white: measured white at 0 and 2 run-loop drains after the rAF,
the page's own colours from 4. The capture path settles six drains first.

## What the arm draws

Styled page, 240x160 at 2x, capture after the settle. The app row is `startup-first-show.ts` on
the same machine, same capture unit.

| arm | main-menu items | window colours |
| --- | --- | --- |
| `bare-inline` (old floor) | no bar | `#1f8cbe` 61.7%, block present |
| `bare-launch` (new floor) | 2 | `#1f8cbe` 61.7%, block present |
| app (`startup-first-show.ts`) | 2 | `#1f8cbe` 61.7%, block present |

The new arm draws the same page and the same two-item bar as the app. The old floor composites
the page too once the run loop settles, but it has no menu at all, a state a real app is never in.
The samples are `docs/reviews/perf/startup/vis-bare-launch.json` and `vis-bare-inline.json`.

## Timing

Every run is contaminated by this repo's own definition: one-minute load 2.7 to 4.9, and for part
of the window a sibling lane's `bun test` held one core at 100% (`ps -Ao pcpu,args -r` named it).
Arms were interleaved and paired, and load was read before every run.

Paired floor delta, alternating order, `launch - inline`:

| experiment | n | delta p50 | MAD | launch slower |
| --- | --- | --- | --- | --- |
| floor only | 14 | +17.89 | 7.48 | 13/14 |
| floor and app | 12 | +17.85 | 14.52 | 11/12 |

So the launch finish and menu cost the floor about 18 ms, more than the 12 ms measured inside the
app, and the sign holds in 24 of 26 pairs.

App overhead from the second experiment, same rounds, p50: over the old floor 110.18 (MAD
16.77), over the launch floor 84.00 (MAD 5.14).

The budget script's own numbers, 5 and 9 rounds, all contaminated (load in each JSON):

| floor | runs | bare p50 | platform overhead p50 | app overhead p50 |
| --- | --- | --- | --- | --- |
| `bare-launch` | 5 | 359.10 | 52.92 | 101.60 |
| `bare-inline` | 5 | 356.14 | 39.15 | 95.15 |
| `bare-launch` | 9 | 461.33 | 47.25 | 90.81 |
| `bare-inline` | 9 | 439.28 | 51.09 | 122.24 |

The 5-round pair disagrees in sign with the direct pairing, which is what p50 over five samples
at this load does; the 9-round pair and both direct experiments agree.

## The split of 87.08

The 87.08 ms p50 was not stored anywhere I can read (no doc or sample in the repo carries it), so
it cannot be reproduced exactly. The part that transfers is the measured floor delta: about 18 ms
of any old-floor overhead is the launch finish and menu the floor omitted. So of 87.08, roughly
18 ms is the floor and roughly 69 ms is crust's own work. My own app-over-old-floor p50 today is
110.18, higher than 87.08, so the 69 is a split of that figure, not a re-measurement of it.

## The flag, not a replacement

`startup-budget.ts` gains `--floor <arm>`, default `bare-launch`. The old floor stays runnable by
name for comparison and for the existing samples. The default is the honest floor because a floor
that skips the launch cannot show crust reaching the 10 ms objective at all: about 18 ms of the
overhead would be charged to crust as floor work.

The budget still exits 1 at this load, as before: both crust arms are far over 10 ms.

## Gate

On this tree (`152a8f2d` plus this change, `bun install` run in the worktree):

- `bun check`: no type errors in 1,771 files.
- `bun run check:lines`: PASS.
- `CRUST_TEST=1 bun test scripts/perf/startup-budget.test.ts scripts/perf/startup-bare-arms.test.ts`:
  17 pass, 0 fail, 36 expect() calls, 2 files.
