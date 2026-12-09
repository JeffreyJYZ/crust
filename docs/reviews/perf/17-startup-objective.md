# Startup objective, the whole record

This gathers the startup objective into one place, so a reader need not reconstruct it from
ten reviews. Every figure is quoted from the document, sample, commit or pull request named
beside it. Nothing was recomputed, and nothing here claims the objective is met.

## 1. The objective and what it is measured against

Objective is crust's own startup overhead under 10 ms (`BUDGET_MS`,
`scripts/perf/startup-budget-summary.ts`), not 10 ms process startup. A bare AppKit window and
stock WKWebView already cost 536 to 568 ms to first frame here (`10-startup-bare.md`);
`startup-budget.ts:4-7` says same: crust owns overhead over that floor.

The floor is a minimal crust-shaped app, not an empty AppKit app. `bare-launch` (flags 32, no
bridge, inline HTML, `scripts/perf/startup-bare-arms.ts`), the default since
`16-startup-floor-launch.md`, runs `bare_create`, which builds an `NSWindow` and a stock
`WKWebView`, then calls `-finishLaunching` and installs a minimal main menu before ordering
front; the driver loads the inline `PAGE` and polls the title its rAF callback sets. Minus
bridge, injected scripts, scheme handler and runtime, that is every real app's finished
launch, window, webview and paint shape. The app arm is the fixture built by the repo's own
`crust build`, its binary started directly, never through the dev-mode TypeScript entry
(`15-startup-shipped.md` and budget header). Arms run paired/interleaved as child processes,
order alternating, drift cancels per-pair. A run is refused exit 2 when one-minute load
average is over 2.0 before first arm; end reading recorded in JSON, never refuses a run,
because run's own launches raise it.

First baseline: bare 315.6 ms p50 against crust 367.5, a 51.8 ms paired difference
(`11-startup-baseline.md`, load 9.34 to 9.80). The floor prototype later paired at 2.2 ms over
bare across 15 rounds, moving work from floor to crust rows (`12-startup-floor.md`, branch
`perf/startup-floor`).

## 2. Five instrument corrections

Five readings were wrong for reasons that were not the app: each earlier reading had something that
was not crust, or not the app's steady state, inside the difference.

| Correction | Size | Why the earlier reading was wrong | Carried by |
|---|---:|---|---|
| Probe-only Space placement | 118.3 ms of a 209.5 ms app overhead | The fixture asked for `space: "own"` and the harness hold, work a default app never pays | `13-startup-navfirst.md`, main |
| TinyCC compile of the shim | 21.5 ms on the app arm | A checkout has no `dist/native`, so the shim compiles at launch; a built app dlopens it | `15-startup-attribution.md`, branch `perf/startup-attr2` |
| Floor that skipped `finishLaunching` | about 18 ms | Both floor arms create the `WKWebView` and paint the inline page; the old one ordered front after `NSApplicationLoad` alone, with no finish and no menu, so the 18 ms is flag 32 only, not webview creation or AppKit launch | `16-startup-floor-launch.md`, main |
| WebKit warming per client kind | 67 of 104 ms in the worst pair | A warm floor was paired against a cold app, or the reverse | PR #215 body, branch `perf/startup-tail`; no doc on main |
| Probe window on no active space | every run in that state, unmeasurable | The window was visible and its page loaded, but it landed on a space no display showed, so `rAF` never fired and the arm reported a page failure after 20 s | `46e88548`, main |

Each row's pairs and per-arm figures are in the document it names; the table is summary only.

## 3. The dev arm against the shipped arm

`15-startup-shipped.md` (main) paired dev arm against same fixture built by repo build path,
started directly: dev 442.3 ms, shipped 358.6 ms p50, delta -86.4 over 12 pairs, shipped faster
in 11 of 12. A second 12-pair run gave -79.6, same 11 of 12. All readings contaminated (load
2.53 to 3.29, 3.83 to 5.29 in the first run).

Shipped arm skipped snapshot dev paid, so part of delta was an instrument. Both taking it:

| n=12, p50 | dev | shipped | paired delta |
|---|---:|---:|---:|
| first run, before the shared snapshot | 442.3 | 358.6 | -86.4 |
| re-run, both arms snapshot | 403.5 | 369.6 | -39.2 |

Snapshot costs 20.0 ms dev, 22.0 shipped; per-pair difference 0 to 5 ms, p50 2, so -39.2 to
-60.0 is not a 21 ms harness win, pairs reorder around median. -86.4 does not reproduce: dev
arm now dlopens prebuilt shim at 4.1 ms, first run compiled it at 21.9.

## 4. What was removed and what it was worth

**The shim preflight.** Two things share that name. The 105-selector preflight in
`src/platform/darwin/appkit.ts` still runs (2.0 ms, tied with menu install, audit: not worth
cutting, `12-startup-platform-attr.md` branch `perf/startup-platform-attr`;
`docs/plan/perf/startup-audit.md` branch `perf/startup-audit`). What left was TinyCC compile
behind it: budget shim preflight (`scripts/perf/startup-budget-shim.ts:21-26`) builds
`dist/native` once before any sample, so ~21.5 ms compile never charged to crust; prebuilt
`dlopen` costs 0.56 to 0.62 ms warm, 3.26 cold, against 23 ms compile in
`11-startup-baseline.md`.

**The import graph, 20.47 to 10.53 ms.** #206 (`314bab5f`, main) kept runtime off plugin,
config and bridge barrels; each consumer imports module it uses. `src/runtime.ts` import:
20.47 ms median before, 10.53 after (commit message); unchanged plugin barrel 12.8 to 13.5
across both, so drop is not load drift. Both runs contaminated, load 2.9 and 2.3.

**The pump starting with the launch.** `15-startup-pump.md` (main) starts pump at launch, not
after `ready`. Over 12 paired rounds first frame p50 fell 515.1 to 494.1, document served
478.5 to 456.5, `ready` rose 361.1 to 374.7. Mean first-frame delta -30.6, sd 25.3, t about
-4.2, negative in 12 of 12; without warm-up pair -24.2, still 11 of 11. Verdict about 21 to
22 ms at p50, projecting 184.5 ms objective line to about 163.5. `ready` cost is mount and
pump sharing one thread.

**Two flakes fixed on the way.** #204 (`3db6cbfe`, main) changed `src/plugins/shell-stream.ts`:
a quiet-window settle cancelled the drain's reader, so a consumer stalled past 750 ms discarded
rows the writer produced. Only a ceiling cancels it now. With a 900 ms stall the old wait
settled at 2 of 10 rows, a raw pipe later saw all 10, the new one lands all 10. Same PR fixed
the dev reload test: `fs.watch` arms asynchronously, a token written right after could be lost
(9 of 300 runs under load; an independent raw watcher missed the same writes, so the miss was
in the notification). Test retries through `publishReload` until a frame proves the watch live,
then writes one final token, asserts exactly one frame.

## 5. What was measured and rejected

**Mounts after the first painted turn.** `16-startup-postpaint.md` (main) armed deferred mounts
on the pump's first painting tick via two optional `Platform` members, `afterFirstPaint` and
`stopPump`. First 10-pair run: first-frame median -17.2, `ready` +24.5. After #202 merged, the
deciding ABBA run (12 rounds) put combined against #202 at +3.8 ms median (+2.7 mean) on frame,
+4.5 (+2.0) on `ready`, no arm separated. First frame quantises to vsync, about 16 ms, swamping
2 to 4 ms deltas. Rejected: two optional members, later `ready`, no evidenced benefit. #209
closed, code stays on `perf/startup-postpaint`.

**Inline document loading.** `15-startup-inline.md` (branch `perf/startup-inline`) served first
document from bridge's own state, not loopback HTTP fetch. Over ten clean pairs document served
31.7 ms earlier on mean (median -31), first frame 18.2 ms later (median +21.5, 9 of 10
positive): HTTP round trip overlapped WebKit compositor warm-up, not adding to it. Not a
startup win, kept on branch for record.

**The first pump tick.** `15-startup-pumptick.md` (main): 22.6 ms p50 wall, 14.4 CPU, six
clean runs. Of that, 20.3 ms wall (13.0 CPU) is remainder after painting check; dyld count
rises 1160 to 1162 on tick 0 (`ScreenTime.framework`, `FamilyControlsObjC.framework`), flat
on tick 1, then 1162 to 1165 on tick 2 with
`SafariSafeBrowsing`, `LinkSecurity` and `AccessibilityBundles`. An in-process probe with no
window loaded 548 images on first call: AppKit one-time event-service warm-up, not crust code,
nothing avoidable; warming the stack earlier needs its own pair.

**Deferring `finishLaunching`.** `15-startup-finish.md` (main): whichever of finish and menu
goes first pays 10 to 13 ms, second 1.4 to 1.9; deferring both gives white frame, no menu: one
must precede the raise, menu before it for a complete bar. Paired deltas inside noise (p50
-14.59, MAD 13.26). Rejected, pinned in `src/platform/darwin/window-create.test.ts`.

## 6. Where it stands

Objective not met; clean-run spread straddles target rather than meeting or missing it.

| reading | p50 | p95 | floor p50 | app p50 | start load |
|---|---:|---:|---:|---:|---:|
| earlier | 13.08 | 132.65 | 404.00 | 410.30 | 1.96 |
| middle | 12.36 | 31.86 | 332.84 | 346.48 | 1.81 |
| latest, primed | 15.38 | 33.41 | 319.74 | 335.05 | 1.82 |
| with native marks | 19.10 | 32.03 | 325.23 | 346.62 | 1.96 |
| ninth, primed | 26.97 | 32.92 | 318.68 | 348.05 | 1.92 |
| eleventh, valid load | 20.42 | 34.64 | 319.02 | 346.76 | 1.88 |
| twelfth, valid load | 18.19 | — | 323.82 | 348.18 | 1.91 |

Twelve readings span 8.91 to 26.97 ms p50, median 16.23, range 18.1 ms. The two at valid start
load read 20.42 and 18.19, so verdict unchanged: objective not met. Twelfth reconstructs from
archived samples at exactly reported 18.1926, all eleven per-round deltas positive, closing
the pairing question.

p95 fell fourfold, app unchanged: `roundLaunches` plus `PRIME_ROUNDS` (kept launch follows
discarded launch of its kind; cold cost only in navigation-to-first-frame segment). Bytecode
did not move number: entry 18.6 to 4.6 ms, overhead 13.08 to 12.36. Likely frame
is gated by WebKit's web process, as the inline-document and paint-wait results both showed.

**The swing, named (2026-12-09).** The first row predates the warm-up pairs. WebKit warms per
client kind (bare and platform share the bun kind, the compiled app is the other); the old
rotation gave a warm platform against a cold floor (`-4.95`), cold cost only in
navigation-to-first-frame. Warm-up pairs plus `PRIME_ROUNDS = 1` keep kept launches warm,
session-start costs on discarded launches, rotation indexed so the prime shifts nothing.

The nanosecond marks split the path, but the roughly 7.3 ms sum is crust's named phases inside
their brackets only, and none is large. Outside it, inside the measured overhead, sit the
`conditionsDone` to `shimLoaded` gap (bridge bind, logger, `run()` preamble, no floor
counterpart), the paired snapshot difference (p50 2 ms, range 0 to 5, section 3), and the
fixture-only fallback mount and crash-unit dlopen in the shim span (1.12 to 1.63 ms,
`20-startup-eval2.md`), corrected out of the sum yet paid by the fixture. The 2.4 ms
shim-to-entry span is the shipped figure; the table's 3.2 to 4.6 ms is that fixture artifact,
the snapshot await yielding before `run()` landing mount and dlopen inside it. No exclusion is
a named phase, so the remainder after 7.3 ms cannot be called platform work. Window and
webview creation read 18.8, 18.6 and 18.3 ms; load issue reads 26.57 against the floor's 23 to
24 (`#230`), delta inside the `loadRequest:` send on a differently configured webview, not in
crust preparation between marks. Document-to-first-frame is not one span twice: app runs
`loadRequestIssued` to `firstFrameReportReceived` (marks 10 to 13), floor runs driver
`loadIssued` to `firstRaf`. Starts are native vs driver marks after the load call; ends are
report receipt vs poll detection of the title the page's rAF set. So 233.7 against 234.0 bounds
only a large difference between two differently anchored totals, not a few ms inside either
(`21-startup-hypotheses.md`, hypothesis 2).

Remainder now aimed at two segments: bridge transport (`bridge-static` vs `webview-only`: one
driver, one `PAGE`, bridge localhost, no injected scripts) and crust runtime above static page
(app vs `bridge-static`). Next measurement, not closed verdict (`perf/startup-arms`).

An audit on archived measured samples (`#234`) cleared the harness: eight paired rounds gave deltas
59 32 30 42 17 12 24 26, median +29.9 against an arm difference of +27.4, so the arms agree.

## 7. What would make the number wrong again

**The load gate.** Only start gates: over 2.0 refuses exit 2, end recorded never refuses.
Start load does not explain spread: eight readings ranged 1.81 to 1.98, overhead 8.91 to
19.10 (r 0.49), variance intra-run; below 1.5 unreachable, `opencode` holds 40 percent core.

**The pairing.** Arms interleave with alternating order. Unpaired p50s drift, and a 5-run pair
once disagreed in sign with direct pairing (`16-startup-floor-launch.md`). `roundLaunches`
removes per-kind warming discarding first of each arm's two launches per round; budget
discards first round too (`PRIME_ROUNDS`, `startup-budget-plan.ts`, 6 launches, about 2-3 s),
session-start costs never reach kept set.

**The app arm being a compiled build.** Dev-mode TypeScript entry is not what a user starts:
imports runtime graph, may TinyCC-compile shim. Shipped arm does neither; -86.4 to -39.2 is
this check applied once.

**The floor default.** `bare-launch`, never `bare-inline`: both arms create `WKWebView`, paint
inline page, so roughly 18 ms between them is flag 32 only (`finishLaunching` plus menu), not
webview creation or AppKit launch; `--floor bare-inline` stays comparison only.
