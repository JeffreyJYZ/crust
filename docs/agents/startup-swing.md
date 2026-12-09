# startup-swing lane notes

Objective: startup overhead under 10 ms; two quiet budget readings (floor 404.00 vs 332.84,
platform overhead p50 -4.95 vs +34.51, app overhead 13.08 vs 12.36) disagree by more than the
metric. Find the state-dependent arm with `--keep` evidence, propose a stabilising rule, prove
three agreeing runs.

Scratch (outside repo): `$TMPDIR/opencode/startup-swing/` holds `analyze.ts`, `analyze-seq.ts`,
`run-budget.sh`, `seq.ts`, and keep dirs `run1`, `run2`, ...

## Client-kind grouping (run1 keep data, 11 rounds, start load 1.84)

Warm-up launches are bimodal by the previous kept arm; kept launches are always warm:

- bare warm-up after app kept: 405-439 ms (firstRaf segment 221-241); after platform kept:
  330-335 ms (firstRaf 144-158). Bare kept (after bare warm-up): 319-338 either way.
- platform warm-up after app kept: 402-426 ms (navigation segment 194-221); after bare kept:
  339-366 ms (navigation 133-157). Platform kept: 348-371.
- app warm-up after bare or platform kept: 370-434 ms. App kept: 330-348.

So bare and platform share a client kind (both bun-hosted drivers) and app is the other kind
(compiled crust-app binary). The cold-kind cost (~50-90 ms) lands in the navigation/firstRaf
segment and is absorbed by the discarded warm-up in every round of run1, round 0 included
(appW 410.7 first launch of the session -> appK 330.4).

Run1 summary (start load 1.84, reported load 2.69 end-driven, wall 28 s, 11 kept/arm, 66 launches):
bareP50 333.72, platformP50 354.36, overheadP50 23.67/-p95 38.26, appP50 344.04,
appOverheadP50 8.91/-p95 14.76, shim platform=dist, app=bundle. Frontmost QuickFox before and
after; no leaked arm processes.

Run2 (shell-pre load 2.06, budget gate passed after builds, wall 27 s): bareP50 335.00,
platformP50 357.82, overheadP50 21.21, appP50 347.49, appOverheadP50 12.78/-p95 31.32.
Per-round kept pattern same as run1: warm-ups cold by predecessor kind, kept warm; one kept
outlier (app r9 361.3 after a fast 365.4 warm-up). Run1->run2 spread: app overhead 3.9 ms,
platform overhead 2.5 ms.

Run3 (start load 1.98, wall 27 s): bareP50 335.37, platformP50 357.18, overheadP50 34.20,
appP50 346.01, appOverheadP50 11.68/-p95 40.89. Three-run spread: app overhead 3.9 ms
(8.91/12.78/11.68), platform overhead 13.0 ms (23.67/21.21/34.20), bareP50 1.7 ms.
Round-0 kept launches are not elevated in any run (bare 323.8/322.6/319.9, platform
348.8/353.4/345.4, app 330.4/334.8/333.7 - all at or below their medians).

Fresh-binary first exec: the session's first app launch (round-0 warm-up, binary rebuilt
before the run) records entryFirstLine 24-26 ms against 4.3-7.8 ms for every later app
launch in runs 1-2. The warm-up pair absorbs it; round-0 kept entryFirstLine is 6.4 ms.
Baseline gate before any change: `bun check` clean in 1,797 files; budget/plan/keep/gate
tests 37 pass.

Segment localisation (medians pooled over runs 1-3, predecessor = previous kept arm):

- bare warm-up after app: firstRaf segment 220-225 ms; after platform: 139-156 ms. Every
  other bare segment identical (window 111-123, cc 13-15). Bare kept firstRaf 150-157 always.
- platform warm-up after app: navigation segment 197-206 ms; after bare: 154-156 ms.
  platform.start() and window-create identical cold vs warm. Platform kept navigation 155-156.
- app warm-up after bare/platform: runReturned->navAt 183-211 ms against kept 146-157 ms;
  entry->runReturned ~155-172 ms both. Long-idle run1 first app warm-up additionally paid
  entry->runReturned 212 ms (service cold) on top of the 25.7 ms fresh-binary entry; runs 2-3
  first warm-ups paid only the entry cost (360-361 ms totals, normal intervals).

Cold-kind cost is a navigation/first-frame wait for a WebContent process, never shim,
platform.start, bridge or snapshot work. Shim routes stable in all runs: platform=dist
(worktree dist/native), app=bundle (Contents/Frameworks), both ~0.3-0.7 ms dlopen.

## Transition probe (seq1, 66 single launches, shell-pre load 2.82 contaminated, wall 26 s)

Consecutive blocks: first launch after a kind switch is cold (bare after app 387.9, app
after bare 369.6, platform after app 382.8-388.1), the rest warm. Bare after a platform
block is warm immediately (330.6, no spike). Alternating single launches (the pre-#215
instrument): bare/app alternate cold every launch (bare 413.5-421.7, app 398.1-417.8 after
the first pair), platform/app alternate cold (platform 382.6-431.6, app 377.2-405.2), and
bare/platform alternate warm after the first bare (403.2 after app, then bare 330.1-349.9
and platform 346.5-363.5). One warm-up launch per kind switch is enough: in every block
the second launch is already at block-warm values.

Residual: bare-only block launches (301.5-311.8) run ~25 ms below budget bare kept
(333-335 median); the gap is the window segment (94-100 ms in block against 111-120 ms
budget medians), firstRaf segments match (~145-157). App and platform block-warm values
match their budget kept ranges, so the residual is bare-window-specific and common to
both paired overheads within a round.

## Rule implemented (pending validation runs)

Prime round: `PRIME_ROUNDS = 1` in `startup-budget-plan.ts`; the budget runs
`runs + PRIME_ROUNDS` rounds and keeps nothing from round 0 (all launches labelled
warm-up in `--keep` output). Cost one round, 6 launches. Plan tests pin the prime round
(39 budget/plan/keep/gate tests pass; check clean 1,797 files; check:lines PASS).
Doc §6 of `17-startup-objective.md` updated with the swing explanation; validation
numbers pending. Validation attempt val1 refused at load 2.44 (contaminated, no
samples); retrying as load decays.

Validation val1 (prime instrument, start load 1.89 shell-pre, reported load 5.50
end-driven, wall 30 s, 11 kept/arm from 72 launches): bareP50 326.06, platformP50
359.07, overheadP50 35.92, appP50 334.21, appOverheadP50 8.78/-p95 27.55,
appAfterSnapshotOverheadP50 13. Prime round kept nothing (round 0 warm-ups: app
399.2, bare 433.4, platform 359.8). Wall delta against the 27-28 s baseline runs is
the prime round's 6 launches. Labelling: the budget gate passed at start load
<=2.0, but an external spike during the run put per-sample start loads at 5.5-6.3
(baseline runs1-3 reached only 2.92-3.21 intra-run from their own launches), so
val1's samples are contaminated by the conditions definition even though its
summary sits in the baseline family; val2/val3 must run at sustained low load.
Val2 attempt 1 refused at load 2.47 (contaminated, wall 1 s, no samples); machine
load plateaued 2.3-2.5 through 08:08 (Brave extension renderer and system daemons),
decay waits in progress. If no sub-2.0 gate moment arrives, val2/val3 run under
`STARTUP_BUDGET_MAX_LOAD` raised just over the observed load and are labelled
contaminated with their per-sample start loads, per the brief's labelling rule.
Val3 attempts then refused at load 2.00 (printed line, actual reading a hair over)
and 2.32 (Brave renderer 115% plus duetexpertd 97% in the same read), walls 0-1 s.

Validation val2 (prime instrument, gate start load 1.91, wall 30 s, reported load
6.17): bareP50 323.26, platformP50 359.67, overheadP50 34.17, appP50 344.45,
appOverheadP50 20.56/-p95 33.36. Per-sample start loads jumped 2.15 to 6.63-6.94
mid-run (val2's own launches plus WindowServer/MenuBarAgent spikes in its post
reads), so val2 is intra-run contaminated like val1; its app arm (344.45) matches
baseline app medians 344-347 while its bare median ran ~11 ms fast, inflating the
paired overhead. Val1->val2 app spread 11.8 ms, over the metric, both runs
contaminated intra-run; clean prime runs still needed.

Phase-shifted prime runs val3/val4 (env ceilings 3.0, labelled contaminated;
shell-pre loads 1.99/2.09, walls 30 s): appOverheadP50 19.46 (bareP50 325.74) and
17.68 (bareP50 335.07). Pooled bare slot-1 kept medians across the four
phase-shifted prime runs run 315.1-322.9 against 333.7-335.8 in the three baseline
runs, a ~15 ms fast slot that inflates paired app overhead. Rotation now indexes
kept rounds, so a prime round cannot shift the kept sequence phase; the prime
round itself uses the first rotation order. Rotation-restart prime runs val5/val6
(env ceilings 3.0/3.5, labelled contaminated; shell-pre loads 2.80/2.86, walls
29-30 s): appOverheadP50 14.05 (bareP50 332.29, bare slot-1 median 332.3) and
10.84 (bareP50 334.93, bare slot-1 median 319.8). The slot-1 effect is suggestive
under the shifted phase and mixed after the restart (val5 restored, val6 fast);
the restart's solid justification is constructional: the kept sequence is then
identical to the pre-prime instrument, with only the prime launches added.

Rotation-restart validation val7 (env ceiling 3.5, labelled contaminated;
shell-pre load 3.49, wall 30 s): bareP50 326.62, platform overhead 29.72, app
overhead 9.46, bare slot-1 median 326.6. Current-instrument trio (val5/val6/val7)
app overhead spreads 4.6 ms (14.05/10.84/9.46), platform 4.9 ms; with the baseline
trio (identical kept sequence by construction) six app readings span 8.91-14.05 ms.
Prime cost measured: walls 29-30 s against 27-28 s baseline at 11 kept runs, so
6 launches cost about 2 s. Val6 first attempt refused at load 3.03 over env
ceiling 3.0; val3 natural attempts refused at 2.00/2.32/2.07 before its env run.

## Historical swing shape

Earlier reading (floor 404.00, platform overhead -4.95) is the reading quoted in PR #214's
comment and carried into `17-startup-objective.md` at #217; #214 landed 2026-12-09 04:41 and
#215 (warm-up pairs, `roundLaunches`) at 05:57 the same day. The two readings straddle #215,
#218 (module graph 266->100) and #220 (bytecode). Pre-#215 rotation puts platform after bare
(same kind, warm) in 2 of 3 slots while bare follows app (cold) in 2 of 3 and app follows a
bun-kind arm (cold) always - that predicts platform absolute nearly unchanged across the
instrument change while bare and app medians drop ~70 ms. To confirm on current code: the
alternating sequences in `seq.ts` (single launches, no warm-up pairs) should reproduce the
cold medians per arm by predecessor.

Platform arm vs #219: #219 touched `startup.ts` only in its timeout error text; the platform
arm's occlusion acquire predates #219 (#97). #219 added the app arm's probe occlusion
(`probe-occlusion.ts`). No #219 effect on the platform arm.

Platform arm is not rebuilt between budget runs: it is the bun driver `startup.ts` launched
per sample; `ensurePrebuiltShim` builds `dist/native` only when absent and never rebuilds a
present shim. The app arm binary IS rebuilt every run (`buildAppArm`), with the prebuilt shim
copied into the fixture's `dist/native` for the build and removed after.
