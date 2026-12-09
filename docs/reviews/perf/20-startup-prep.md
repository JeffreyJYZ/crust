# 20: the window-preparation split, head segment and selector preflight

Objective: crust's own startup under 10 ms, currently reading `appOverheadP50`
20.42 at a valid start load with a median of 15.38 across eleven readings
(`17-startup-objective.md`). This lane splits the two spans the phase table
left unsplit, the 1.667 ms head segment of window preparation
(`startup-loadissue/report.md`) and the 2.1 ms selector preflight, and changes
nothing: neither span contains crust work above half a millisecond that the
first frame does not need.

## The selector preflight (2.1 ms): fixed first-touch cost, not check cost

Method: the real preflight loop (`src/platform/darwin/preflight.ts`, 105
entries: 22 class, 83 instance; 17 distinct owner classes, 93 distinct
selectors) replayed in twelve fresh bun processes against the prebuilt shim,
instrumented per operation, plus a second cached pass and an uninstrumented
control pass in the same process. Frontmost was Brave Browser before and
after every launch through `probe-run`; load sat at 3.03 falling to 2.95.

First pass median wall 2.403 ms, split by operation:

| operation | first pass | cached second pass |
|---|---:|---:|
| `cls()` (17 first `objc_getClass` incl. string encode) | 0.170 ms | 0.014 ms |
| `SEL()` (93 first `sel_registerName` incl. string encode) | 0.151 ms | 0.006 ms |
| the check FFI (`shim_responds` / `shim_instance_method`) | 2.060 ms | 0.028 ms |
| whole loop | 2.403 ms | 0.071 ms (control 0.060 ms) |

Per entry, by median across the twelve processes, the first five entries are
the whole story:

| entry | median |
|---|---:|
| #0 `+[NSApplication sharedApplication]` (class) | 1.808 ms |
| #3 `+[WKWebView alloc]` (class) | 0.239 ms |
| #2 `+[NSView alloc]` (class) | 0.044 ms |
| #1 `+[NSWindow alloc]` (class) | 0.038 ms |
| #4 `+[NSLayoutConstraint constraintWithItem:...]` (class) | 0.017 ms |
| remaining 100 entries, sum of medians | 0.238 ms |

Entry #0 is 1.72 ms of pure `shim_responds` (its `cls()` is 0.085 ms of the
0.170 above): the first `respondsToSelector:` send to the NSApplication
metaclass in the process, which realises the class. The order probe decides
whether that is check cost or first-touch cost. Twelve interleaved fresh
processes per mode: responds-first (check, then `NSApplicationLoad`, then the
`sharedApplication` send) chains at a median 35.699 ms for the three calls
together; send-first (`NSApplicationLoad`, the send, then the check) chains
at 35.724 ms. The 1.7 ms moves into `NSApplicationLoad` when the check is
skipped and the total does not move. WKWebView reads the same way: the
`alloc` entry chain is 0.281 ms responds-first against 0.257 ms send-first,
the first `alloc` send paying the 0.249 ms realisation itself. NSWindow is
0.007 ms in both orders. (The 34.6 ms `NSApplicationLoad` in this bare probe
is cold-process cost with no runtime around it; the chain comparison, not the
absolute, is the evidence. In harness context the frameworks are resident
and the same total reads the quoted 2.1 ms.)

So the preflight's removable crust cost is the cached pass: 0.060 to 0.071 ms
for all 105 checks once classes and selectors are registered, which is the
0.07 ms the previous lane measured when it deferred the panel, cursor, window
state and chrome selectors. Nothing above half a millisecond is crust's: the
2.1 ms is per-process first-touch cost (class realisation on the first
`objc_getClass` / `respondsToSelector:` per class, selector registration)
that the sends which need those classes pay instead when the check does not
run first. The eager set and every named refusal stay exactly as they are.

## The head segment (1.667 ms): no item above half a millisecond

Method: temporary `performance.now()` stamps inside `window-create.ts` and
`media-capture.ts`, removed after measuring (both files byte-identical to
main), driving the real `DarwinPlatform` in twelve fresh processes through
`probe-run` (prebuilt shim, activation never, the fixture's 240x160 window
and title, a token URL so the bridge install runs). Frontmost was Brave
Browser before and after every launch (fullscreen, so `probe-run` skipped
its restore and Brave stayed frontmost; nothing was activated). Load sat at
3.43 rising to 4.27, so absolutes are contaminated by the repo definition and
the split, which held tight across all twelve rounds (head range 0.81 to
0.90 excluding a 1.21 first round), is the measurement.

`webviewCreated` to pre-constraints, the head segment, median 0.859 ms here:

| operation | median |
|---|---:|
| `shim_install_accepts_first_mouse(cls("WKWebView"))` | 0.118 ms |
| material / devtools checks (skipped, no material) | 0.017 ms |
| media capture entry | 0.031 ms |
| `mediaCaptureUnit()` load (locate + second `dlopen` of the prebuilt) | 0.131 ms |
| `shim_media_capture_install` in C + assert | 0.077 ms |
| `contentView` send + guard | 0.011 ms |
| `addSubview:` send + guard | 0.421 ms |
| `setWantsLayer:` send + guard | 0.041 ms |
| `setTranslatesAutoresizingMaskIntoConstraints:` + guard | 0.005 ms |

The segments after the head match the previous lane to within noise
(constraints 0.221 against 0.225, title and collection behaviour 0.514
against 0.587, bridge install 0.163 against 0.156), which reads the head
difference (0.859 here against 1.667 there) as the dev arm's TinyCC media
unit compile: that lane's rounds ran the TinyCC dev arm by its own report,
and a TinyCC compile of the one media unit is the same order as the 0.8 ms
gap, while this probe dlopens the prebuilt at 0.131 ms. Stated as inference
from the matching segments, not as a re-measurement of their arm; on the
shipped path the head is the 0.859 ms above.

The largest item, `addSubview:` at 0.421 ms, is the AppKit send itself: the
`contentView` segment bounds one guard plus one send at 0.011 ms, so the
guard machinery inside these segments is hundredths at most and the rest is
the first attach of the WKWebView to the window's content view, platform
work the first frame needs before constraints can pin anything. The two
crust-owned candidates under it, the media unit's second `dlopen` (0.131 ms,
removable in principle by binding its two symbols through the main shim
table, at the cost of the older-asset compile fallback) and the
first-mouse IMP install (0.118 ms), sum under half a millisecond together.
The briefed threshold, crust-owned and removable above 0.5 ms, is not met in
either span, so no code changed. One adjacent observation, outside the two
briefed spans and also unchanged: the title and collection-behaviour segment
after the constraints reads 0.514 ms here (0.587 in the previous lane), just
over the half-millisecond line, and is a candidate for a future lane only if
its title readback check is judged dispensable, which this lane does not
judge.

## Harness readings

Three primed runs, `--runs 11 --keep docs/reviews/perf/startup`, every launch
inside the budget under `probe-run`, nothing activated. Machine load refused
the default gate first (`REFUSED load 3.39 exceeds 2` at a start load of
3.39, exit 2, frontmost Brave Browser before and after), load never fell to
2.0 while the owner was active, so the triple ran with the harness's own
ceiling raised by env (`STARTUP_BUDGET_MAX_LOAD=6`). By the repo definition
these readings are contaminated; the load beside each is the run's own
recorded maximum of start and end load. No code changed in this lane, so
they are baseline-shaped, for size against the eleven-reading median of
15.38, not a verdict on any change.

| run | appOverheadP50 | appOverheadP95 | load | frontmost |
|---|---:|---:|---:|---|
| 1 | 10.91 | 40.16 | 3.21 | Brave Browser before and after |
| 2 | 13.95 | 37.48 | 3.25 | Brave Browser before and after |
| 3 | 14.35 | 35.20 | 4.11 | WeChat before and after |

Run 3's first attempt skipped by name before any reading
(`SKIPPED on-screen`, exit 3: the woken probe window was listed on screen,
so the guard refused it over the owner's work) and the retry above is the
third reading. Triple median p50 13.95 ms, inside the historical band. Plainly:
there is no change in this lane to show in the triple, and nothing here
supports merging one.

## Gates

- `bun check`: No type errors in 1,803 files (after `bun install` in the
  fresh worktree; the first run refused on the one uninstalled dependency).
- `bun run check:lines`: PASS, no file exceeds 200 lines.
- `probe-run bun test src/platform/darwin/shim.test.ts
  src/platform/darwin/platform.test.ts
  src/platform/darwin/window-create.test.ts
  src/platform/darwin/arity.test.ts`: 30 pass, 0 fail, 130 expect() calls
  across 4 files; frontmost Brave Browser before and after.
