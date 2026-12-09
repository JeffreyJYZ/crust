# The pump dials, measured: no reliable improvement, defaults stay off

Both dials were merged env-gated and default off, on the hypothesis that the first pump tick
was serial ahead of the load and that a 16 ms pump interval put the mean paint wait at 8 ms.
`docs/reviews/perf/22-pump-cadence.md` recorded the mechanism and what would falsify it.

This is the first run in which either dial produced numbers.

## The run

`probe-run bun scripts/perf/startup-pump-ab.ts --rounds 8`

Ceiling `STARTUP_BUDGET_MAX_LOAD=8`, one build, env set per launch, cell order rotating by round,
one discarded warm-up per cell, n = 8 kept launches per cell.

Load at start 3.48, at end 6.90. The frontmost app was Brave Browser before and after every
launch, and nothing was activated.

| cell | totalP50 | afterSnapshotP50 | pairedVsControlP50 | firstPumpAfterLoad |
|---|---:|---:|---:|---:|
| control | 326.6 | 302.0 | 0.0 | 0/8 |
| defer | 346.0 | 323.0 | +16.8 | 8/8 |
| fast | 322.5 | 298.0 | +2.5 | 0/8 |
| both | 320.0 | 297.0 | -6.7 | 8/8 |

## What it says

**Deferral is worse, not better: +16.8 ms.** All eight defer launches show the first pump entering
after the load was issued, so the treatment was applied. This repeats the lesson the selector
preflight order probe taught, where responds-first measured 35.699 ms against send-first at 35.724:
moving a cost off the front of the order does not remove it, it relocates it. Here it lands later
where it is more expensive, because the pump has to catch up on work the launch already queued.

**Fast boot cadence is +2.5 ms, inside noise.** Eight launches at a 4 ms interval against eight at
16 ms cannot resolve a 2.5 ms difference while the load itself moved from 3.48 to 6.90 during the
run. The archive analysis already bounded what was available here: paint is immediate in 210 of 254
recorded launches and one interval late in 40, so the best case was ever that minority rather than
the full mean.

**Both at -6.7 ms contradicts its own parts, so it is not an effect.** Deferral alone is +16.8 and
fast alone is +2.5, so a combined cell cannot honestly be better than both by 19 ms. That cell is
measuring an interaction or the drift that pushed the load to 6.90 by the end, which means this run
can rule a dial out and cannot rule one in.

## Consequences

- Neither default flips. `CRUST_DEFER_FIRST_PUMP_TICK` and `CRUST_FAST_BOOT_PUMP` stay off, and the
  env-gated code stays as the instrument that produced this result.
- The pump is not where the remaining time is. The deferral result points away from pump placement
  entirely, and the cadence result cannot be separated from noise at this load.
- The measured remaining cost is the boot bundle's own CPU: 26.27 ms of paired CPU against 10.79 ms
  of paired wall in the same window, with the app segment at 0.71 to 0.86 CPU against the floor's
  0.27 to 0.31 over comparable spans. That is work crust executes, and the next record is its
  owner split.

## What this run cannot say

Every number here is above the load gate's 2.0, and the drift within the run is larger than the
effect being tested for `fast`. A quiet-machine rerun would tighten the `fast` cell and could in
principle move `both`, but it cannot rescue `defer`, which was worse in every single pairing while
the load was lowest at the start of the run.

## The runner replicated the one negative result

The same 2x2 was dispatched to a GitHub runner through `startup-measure.yml`, `--rounds 8`, ceiling
400, load 11.21 decaying to 7.07. Absolute totals differ by 4.6 times because contention scales the
whole launch, but the paired cells are directly comparable in sign.

| cell | local, load 3.5 to 6.9 | runner, load 11.2 to 7.1 |
|---|---:|---:|
| defer | +16.8 | +41.0 |
| fast | +2.5 | -54.1 |
| both | -6.7 | -85.9 |

`defer` is worse on both hosts at two very different loads, which is a replication rather than a
second sample of the same noise. `fast` and `both` change sign between hosts, so neither is an
effect on either machine and neither should be read as one.

That settles the dial question in the only way two contaminated machines can: the deferral is
rejected twice, and the cadence dial has no supporting evidence anywhere.