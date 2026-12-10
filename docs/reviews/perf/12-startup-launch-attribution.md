# Startup launch attribution: finishLaunching, menu install, selector preflight

**Verdict: none of the three moves on its own.** `finishLaunching` and the main-menu install share
one pool of AppKit setup work, so removing either only moves the cost into the other; the window path
needs almost every preflighted class anyway, so an incremental preflight saves nothing measurable.
The only measured recovery is deferring **both** `finishLaunching` and the menu install past the
first frame, about 13 ms of pre-frame work, and that needs a post-first-frame hook at app level plus
proof against the documented WebKit layer drop, neither of which is in this lane's scope.

## Method

- Harness `scripts/perf/startup.ts` (the platform arm), run through
  `probe-run -q -c 'bun scripts/perf/startup.ts measure --label <name>'`, window created with
  `activate: false` and `testing.activation: "none"`, so nothing takes focus.
- Temporary `performance.now()` marks around each call in `startAppKit`, printed under an env flag,
  and one env-gated variant switch per experiment. All marks and switches were removed before the
  final commit; no sample JSON from these runs is committed.
- Machine load 1.9 to 2.3 across the runs. The harness marks these samples contaminated, so stage
  deltas (one process, one clock) are the evidence and the first-rAF totals are directional only:
  one A/B round inverted, which is what a loaded machine does.
- Five runs per arm except where stated.

## Baseline: what `startAppKit` spends (median of 5)

| Stage | ms |
|---|---:|
| selector preflight (105 entries) | 2.4 |
| `NSApplicationLoad` | 38 |
| `+[NSApplication sharedApplication]` | 0.15 |
| `setActivationPolicy:` | 0.55 |
| `finishLaunching` | 11.2 |
| main-menu install | 1.8 |
| **total** | **53.5** |

`NSApplicationLoad` is the largest stage, but the bare arm calls it too (`scripts/perf/startup-bare.c`),
so it sits inside the AppKit floor the budget subtracts, not in crust's overhead. Skipping it measured
no absolute win: `sharedApplication` rose to 30 to 41 ms and the total was unchanged.

## 1. What `finishLaunching` buys

- **Removing it does not save its 11 ms.** With `finishLaunching` skipped, the menu install rose from
  1.8 ms to 10.5 to 14.2 ms and the stage total stayed at about 53 ms. Both draw on the same AppKit
  launch setup, so the attribution between them is bookkeeping, not recoverable time.
- **The current order is the best one measured.** Installing the menu before `finishLaunching` gave a
  total of 57 to 67 ms (worse). Setting the activation policy after `finishLaunching` made the menu
  install cost 11 ms again.
- **It must precede the window for the documented WebKit reason** in `src/platform/darwin/appkit.ts`:
  without it the process sits half-launched and WebKit drops the window layer a few seconds in while
  the page keeps executing. No probe available here observes a dropped layer, so the reason stands
  unchallenged rather than disproven.
- **Deferring both past the first frame is the one move with a measured win.** `finishLaunching` and
  the menu install were called from the harness right after the page's first rAF: pre-frame stage
  total fell from 53.5 to 40.5 ms, and the first-rAF total was 362 ms median against 404 ms baseline
  (paired deltas -80, -15, -63, -5, -23 ms, 4 of 5 rounds better). The window and page kept running
  with the app not yet finished, but only for the 500 ms the probe held it, which says nothing about
  the multi-second layer drop.

## 2. Menu install

The install was measured at 1.8 ms (1.65 to 2.02) in the baseline order. Deferring it past the first
frame leaves the menu bar without its menus while the window is already on screen and the app is
active from window creation, so that gap is visible by construction, and the brief's rule is to
leave it. It is also not independently worth 1.8 ms: with `finishLaunching` skipped the same install
costs 10 to 14 ms.

## 3. Selector preflight

- **The 2.4 ms is first touch of AppKit classes, not per-selector work.** A second pass over the same
  105 entries immediately after the first costs 0.04 ms.
- **Moving the preflight after `NSApplicationLoad` costs nothing.** The late check was about 0.07 ms
  (everything already warmed) and the stage total was unchanged, because `NSApplicationLoad` had been
  paying that warm-up otherwise.
- **Checking half the list saves nothing.** With only the first 56 of 105 entries checked, the stage
  still read 2.25 to 2.32 ms, so the entries behind later features (panels, browser, state commands)
  contribute almost none of the cost. The expensive entries are the window-path classes, which
  startup needs.
- **Skipping it entirely saves about 2 ms** of stage total, but that is the warm-up reappearing at the
  first real send, and the per-send guard in `objc.ts` already refuses a missing selector before
  `objc_msgSend` runs. `src/platform/darwin/shim.test.ts` now pins that: a selector AppKit does not
  implement is named by `preflightError` and refused by the send guard, with the process alive.
- A true incremental split would need each feature to check its own group before its first C-side
  send, which is wiring in the feature modules, outside this lane, and the measurement above says it
  would recover at most a fraction of a millisecond.
