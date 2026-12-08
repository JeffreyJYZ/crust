# Startup: finishLaunching and the menu install at first frame

Measured 2026-12-09 in the worktree `~/dev/worktrees/crust/startup-finish`, branch
`perf/startup-finish`, on `origin/main` (`152a8f2d`), with the prebuilt shim in `dist/native`.
The question: can `finishLaunching` and the default menu install move to after the first
painted frame, so the frame is no longer behind them?

One-minute load was 2 to 6 for every run (other lanes were active), so by this repo's own
definition every timing below is contaminated. The visibility records are load-independent.
No clean budget run was possible under those conditions.

## The split is order-dependent, not a cost of finishLaunching

The two calls were timed inside the real app path (`startup-app.ts`, the fixture runtime), at the
point the window path runs them before the raise. Baseline is ten runs, p50; the other two rows
are one run each, enough to show the swap because the effect is larger than their spread.

| Order | First call | Second call |
| --- | --- | --- |
| finish, then menu (today) | finishLaunching 10.2 | menu 1.85 |
| menu, then finish | menu 10.16 | finishLaunching 1.39 |
| finish, then menu deferred | finishLaunching 13.44 | menu 1.48 |

Whichever call goes first pays 10 to 13 ms of shared AppKit launch and menu setup; the second
pays 1.4 to 1.9 ms. So the 12.7 attributed to `finishLaunching` is really "the first AppKit
setup call", and the same 10 ms would sit on the menu install if the order were reversed. The
pair totals about 12 ms in every order.

## What is visible at the first painted frame

`scripts/perf/startup-first-show.ts`, the window moved off every display right after it is
ordered, never activated, capture at the page's own `DONE` rAF title, window-server pixels at 2x
(480x384 for 240x160). The four rows are the two calls placed before or after `orderFront`.

| finish before raise | menu before raise | Bar items at first frame | Window pixels at first frame |
| --- | --- | --- | --- |
| yes | yes (today) | 2 | page: `#1f8cbe` 61.7%, block `#f2e8d5` present |
| no | yes | 2 | page: `#1f8cbe` 61.7%, block `#f2e8d5` present |
| yes | no | 1 (AppKit's default) | page: `#1f8cbe` 61.7%, block `#f2e8d5` present |
| no | no | none (no main menu) | white `#ffffff` 83%, neither page colour |

The last row is the literal deferral: the page's rAF has fired, yet the window server
composites a white window. A window ordered front with neither call is not a painted window,
whatever the page-side anchor says. One of the two is enough for the page to composite; the bar
is complete only when the menu install ran. With `finishLaunching` alone the bar is AppKit's
one-item default, missing Quit, Copy and Paste.

## Paired first frame and ready

Twelve pairs, A = today, B = both calls deferred to after the page's first rAF, order alternated
per pair, load read before every run (1.97 to 2.36):

- A p50 411.99 ms, B p50 401.91 ms, paired delta p50 -14.59 ms (min -69.72, max 6.89), MAD
  13.26, B faster in 9 of 12.
- `ready` event: B earlier by about 14 ms (paired median), the same shift as the removed
  pre-raise work.
- Verdict: inside the noise by the pre-set rule (absolute median at or below MAD). The median
  matches the measured 12 ms stage cost, but twelve pairs cannot separate it from this
  machine's drift.

Eight pairs with only `finishLaunching` deferred, menu kept before the raise (load 2.60 to
5.92): A 407.88, B 409.07, delta p50 -6.08, MAD 9.70, range -97.09 to 20.13, B faster in 5 of 8.
Inside the noise, as expected when the only removable cost is the 1.4 ms second call.

## Why it cannot be deferred

The ordering invariant is already pinned in `src/platform/darwin/window-create.test.ts`:
navigation, then the launch finish, then the raise. The record above says why. At least one of
`finishLaunching` or the menu install must precede `orderFront` for the window to composite the
page at all, and the menu install must precede it for the bar to be complete. The first of the
two carries the 10 ms shared setup, so moving `finishLaunching` after the frame leaves that cost
on the menu install and saves only the 1.4 ms second call, which the paired run cannot see.
Moving both produces a white first frame with no menu. The answer is no, and the honest next
lever is why the first AppKit call costs 10 ms, not where to put it.

## Gate

On this tree (`152a8f2d` plus this document):

- `bun check`: no type errors in 1,768 files.
- `bun run check:lines`: PASS.
- `CRUST_TEST=1 bun test` on `appkit-deferred`, `window-create`, `window-order`, `app-run`,
  `pump-cadence`, `pump-event-service`, `pump-pool`: 30 pass, 0 fail, 75 expect() calls, 7 files.
