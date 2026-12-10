# The startup budget judges the start load only, and that is deliberate

Found on run 48480376840 for #257. The startup budget job is written to skip a contaminated
runner by name, and it does that when the start load is over the ceiling:

```
#254  48472150861   REFUSED load 81.76 exceeds 8, contaminated   -> named skip, job green
#257  48480376840   start under 8, accepted, then FAIL app overhead p50 122.3525 exceeds 50
```

The second run began on a machine under the ceiling and measured 122 ms, which is the documented
contention signature (`ci.yml` records the runner at load 80 to 135 and the 9x inflation).

## Why the end load is not judged

The obvious fix is to judge the end reading the way the start reading is judged. It cannot be,
and `startup-budget-summary.ts` says why in the comment above `contaminated`:

> Only the load read before the first measurement process exists can decide this: once the run is
> spawning arms, its own processes raise the average, so an end reading cannot be told apart from
> ambient load.

So an end-load refusal would refuse every run, including clean ones, because the harness's own
child processes push the average up while it measures. The instrument is right and the tempting fix
is wrong.

## What to do with a red budget job on a runner

Treat it as provisional and rerun once. The rerun refused at load 12.34 and the job passed. The
per-arm samples carry their own loads, so a reader can still see the contamination after the fact;
the JSON record reports the worst reading of the run as `load`.

## What would actually help

A ceiling that rises with the runner would be a different instrument. A relative comparison already
exists, because `appOverheadP50` is a paired difference rather than an absolute time, so a loaded
host inflates both arms; what it cannot fix is a runner whose load changes between the two arms of
a round, and that is what `roundLaunches` and the rotating order are for.

Nothing here justifies changing the harness.
