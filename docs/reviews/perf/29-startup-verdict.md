# Startup verdict: not met, and the remaining cost is not crust work

The objective was crust startup under 10 ms. It is not met, and this records what is known rather
than what was hoped.

## Where the number stands

Paired app overhead, every reading taken tonight or earlier, each with the load it ran at.

| reading | appOverheadP50 | load | note |
|---|---:|---:|---|
| valid-load baseline | 20.42 | 1.88 | gate satisfied |
| valid-load baseline | 18.19 | 1.91 | gate satisfied, median reconstructed from archived samples |
| twelve-reading median | 16.23 | mixed | range 8.91 to 26.97, spread 18.1 ms |
| after the redirect removal | 10.70 | 3.51 | ceiling raised, contradicted by 19.84 |
| same tree, next run | 19.84 | 5.38 | ceiling raised |
| with the CPU instrument | 10.79 | 4.09 | 26.27 ms paired CPU behind it |
| noisy minute | 6.16 | 6.5 to 7.6 | p95 89.96, no signal |
| lazy plugins, 11 rounds | 14.95 | 2.07 | 6.8 ms less CPU, same wall |
| lazy plugins, 5 rounds | 20.11 | 3.16 | inside main's spread |
| main, 5 rounds | 11.86 | 2.58 | p95 109.16, load 8.04 by the end |

The spread across readings of the same objective is larger than the distance to it. That is the
central fact: on this machine an 8 to 18 ms spread makes a 10 ms target unfalsifiable, which is why
individual readings were never treated as a result.

## What was removed, and what it was worth

| change | effect | evidence |
|---|---|---|
| redirect hop collapsed, mint before navigating | removed a navigation redirect from the app path | one request instead of two, security tests intact |
| probe marks loaded lazily | a gate-off boot evaluates zero probe modules, 96 to 95 | module count with the command that produced it |
| plugins built on first use, darwin barrel unsplit | 6.8 ms of app-arm CPU, 5 to 9 across pairs | interleaved pairs at load 2.2 to 3.4 |
| pump dials | rejected: defer +16.8 local and +41.0 on a runner, fast inside noise | two hosts |

Only the plugin change touched the launch's own CPU, and it sits at the edge of the noise floor.

## Both changes together do move the wall

Measured afterwards as one paired A/B rather than as two separate wall runs: main against a tree
carrying the lazy plugins plus the ten boot modules, same instrument, same night, five rounds each,
run one after the other so the two never contend.

| tree | paired CPU difference | paired wall difference | load |
|---|---:|---:|---|
| main | 38.44 ms | 22.37 ms | 2.33 to 2.74 |
| lazy plugins plus boot modules | 21.83 ms | 12.95 ms | 2.74 to 3.12 |

16.6 ms of CPU and 9.4 ms of wall, and the branch ran at the higher load of the two, so the
direction is not a quiet minute. Neither change showed this alone: the plugin deferral measured
6.8 ms of CPU by itself at load 2.2 to 3.4, and the module removal was reported with no CPU claim
at all because the host could not support one.

That is the first movement in this investigation larger than the 8 to 18 ms spread. It does not
prove the target, because the paired wall difference is still above 10 ms on the better tree, but
it changes the shape of the answer: the remaining gap is one change's worth of CPU, not the
platform's.

The wall half of that did not survive the budget's own statistic, and the disagreement is recorded
rather than resolved by preference:

| measurement | main | both changes | delta |
|---|---:|---:|---:|
| CPU instrument, paired wall | 22.37 | 12.95 | -9.4 |
| budget, `appOverheadP50` | 11.86 (load 2.58) | 10.98 (load 3.11) | -0.9 |

Both are paired medians of per-round app-minus-floor differences, and they disagree by an order of
magnitude on the same night. The CPU instrument runs two arms and alternates their order; the budget
runs five arms in one rotation, so an app pair is measured against a different sequence of
neighbours. The budget's figure is the objective's unit, so the wall claim is 0.9 ms and unproven;
the CPU claim of 16.6 ms stands on one instrument comparing two trees directly.

Best wall reading on a tree carrying both changes: 10.98 ms `appOverheadP50` at load 3.11, p95
35.79. That is 1 ms from the target on a host where the same tree has read 11.86 and 20.11 on other
minutes, so it is not the objective met.

## What the cost actually is

The boot CPU is 141.88 ms inside the entry span and 99.97 percent of it is crust, with the fixture
at 0.03 percent. Inside that span:

- `NSApplicationLoad` alone is 23.1 to 25.4 ms of CPU and 47 to 58 ms of wall. It is required AppKit
  bring-up, and the selector-preflight order probe already showed that skipping the explicit call
  hands the same cost to the next send needing the class, 35.699 against 35.724.
- Window creation and navigation are 81.6 to 88.8 ms of CPU, work the floor pays too.
- The plugin build was 20.1 to 23.1 ms; making it lazy moved 6.8 ms of measured app CPU, so the
  segment figure did not reproduce at that size.
- The runtime above a static page is the segment that swings between 2.4 and 7.4 ms depending on
  the run, and deferring the mount was measured to move 17.2 ms of CPU after ready without reducing
  the whole-boot total, while changing ready ordering and the error surface.

## Why it cannot be closed from here

Three doors are shut by evidence rather than by effort:

- **The measurement.** The gate needs a one-minute load under 2.0. A forty-minute vigil never saw
  below 2.57 while an agent session ran, and a GitHub runner is 4.9 times slower with a delta
  inflated 9 times, so CI ranks segments and cannot report a millisecond figure.
- **The platform.** AppKit bring-up is not crust's to remove, and the order probe proved the cost
  relocates rather than disappears.
- **The remaining crust work.** What is left either moves (mount join, pump tick) or is needed
  before a page can call it (eager plugins, `fs`, crash handlers, deep-link).

## The instrument was measuring a shape no shipped app uses

Found after every other conclusion in this document. `scripts/perf/fixtures/startup-app/main.ts` awaited
`snapshot()` before `app.run()`, so `entry()` resolved with `app.started` false and the fallback mount
ran before AppKit instead of overlapping WebKit's wait as it does in a scaffold app.

```
                 before      after
conditionsDone     29.2        7.0
run() entered      29.7        6.8
mount starts       10.0      181.7     after run:openWindows returned at 181.5
mount built       206.8      195.9     inside WebKit's wait, document served at 308.3
navigation issued 177.8      159.1
first page raf    346.2      328.3
```

Consequences for every figure above:

- Each `appOverheadP50` in the table was a total on the old shape. The app carried an 18 to 23 ms
  pre-launch block of which 14 to 20 ms had no floor counterpart, so the totals overstated the
  launch difference by that much.
- The corrected launch-only figure is `appAfterSnapshotOverheadP50` 15.0 ms at load 3.98, where the
  same metric read 29.0 before. The gap to 10 ms is therefore about 5 ms, not 13 to 18.
- The corrected total read -4.61 ms, which is not a sub-target result but an artefact: the bare arm
  still carries 19 ms of its own pre-launch harness, so the two spans stopped being the same kind.
  A matched figure is about 14.4 ms until the floor is corrected the same way.
- "The spread is larger than the distance" survives in kind, but the bias was larger than the
  spread, so part of the distance was shape rather than noise.
- The platform conclusion survives unchanged: `NSApplicationLoad` is 49 to 54 ms of wall against
  23 ms of CPU, and the floor calls it too.
- The 0.9 against 9.4 wall disagreement survives, because both trees carried the same shape.
- "The remaining work either moves or is needed before a page can call it" needs revising for the
  mount: the deferred plugin build is needed, but in a normal app it overlaps and only the fixture's
  early await put it on the critical path.

Record: `docs/reviews/perf/32-fixture-shape.md`.

## The answer, on matched spans

After the floor was corrected the same way, every arm opens its span after its own first line with
the snapshot beside the launch, and the pre-launch work inside that gap is 1.0 to 2.9 ms on every
arm. Five rounds, ceiling 10, load 5.81:

```
bareP50 301.10   appP50 313.99
appOverheadP50              9.86    p95 41.30
appAfterSnapshotOverheadP50 14.00   p95 47.00
per round launch-only       3.0  47.0  13.0  14.0  16.0
```

**The launch overhead is 14.0 ms, which is 4.0 ms above the objective.**

`appOverheadP50` at 9.86 is below the target and must not be quoted: comparing totals from process
start credits crust for reaching its entry at 5.8 ms against the harness driver's 8.8 ms first line,
so 3 to 4 ms of that figure is the driver's boot rather than crust's work. Adding it back lands on
the launch-only number.

That is the fourth distinct figure this objective has had tonight, after 20.42 gate-valid, 10.98 on
the uncorrected shape, and 9.86 on totals. The 14.0 is the one measured on spans that begin at the
same kind of point, with its own per-round spread visible and one 47 ms outlier named.

Record: `docs/reviews/perf/33-matched-spans.md`.

## What would change the answer

The old answer here was "a quiet host and one change worth more than 8 ms of CPU". Both halves were
wrong, and the record says so.

The largest single improvement tonight came from correcting the harness rather than the product: the
fixture's early `await` put its mount before AppKit and charged crust about 14 ms of launch that a
scaffold app spends inside WebKit's wait. No product change came close to that.

So what would change the answer now, in order of size:

1. Four milliseconds of app-only serial work. The remaining candidates are the crash guard's 1.8 to
   3.2 ms return, deep-link's 1.9 to 7.1 ms install, and config's redundant `stat`. Each is small and
   each has to survive a five-round matched-span measurement to count. That column has now been
   surveyed and is empty: the crash guard's 2.90 ms is a spawn plus five calls that must finish
   before a fault can be recorded, deep link's 0.79 ms is CPU with no wait, and the only removable
   item was one duplicate `stat` worth 0.1 ms. See `35-app-only-survey.md`. Both earlier figures
   came from a trace build compiling missing symbols with TinyCC.
2. A quiet host, meaning one where the gate passes as written, so the 14.0 ms figure can be confirmed
   rather than argued. That has never happened while an agent session runs on this machine.
3. Anything that removes wall without CPU from the launch path, which is the only kind of change that
   has ever moved this number.

Until then the honest statement is that crust's launch overhead is 14.0 ms on matched spans at load
5.81, four milliseconds above the objective, with one 47 ms outlier round named, and that the gate
valid readings of 20.42 and 18.19 were taken on an instrument that charged crust for the harness.

Until then the honest statement is the one the ledger already carries: crust startup is about 10 to
20 ms of paired overhead at loads between 1.9 and 5.4, against a 10 ms target, with the composition
measured, the wins recorded, and the target unproven rather than disproven.