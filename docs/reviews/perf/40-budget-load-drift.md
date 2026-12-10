# The startup budget judges the start load only, and a drifting runner reads as a failure

Found on run 48480376840 for #257. The startup budget job is written to skip a contaminated
runner by name, and it does that when the start load is over the ceiling:

```
#254  48472150861   REFUSED load 81.76 exceeds 8, contaminated   -> named skip, job green
#257  48480376840   start under 8, accepted, then FAIL app overhead p50 122.3525 exceeds 50
```

The second run began on a machine under the ceiling and measured 122 ms, which is 4.9x the local
figure and the documented contention signature (`ci.yml` records the runner load at 80 to 135 and
the 9x inflation). `contaminated(startLoad, ceiling)` is evaluated before the arms run, and the end
load is only reported (`reportedLoad(startLoad, endLoad)`), never judged, so a run that degrades
mid-flight fails the ceiling instead of refusing.

The fix is to judge the end load the same way, which needs three lines in `startup-budget.ts` and
cannot fit while the file is at 206 against the 200-line cap. It needs its own change that moves
something out of that file first, and a test that a start-quiet end-loaded run refuses rather than
fails.

Until then a red startup budget job on a runner is worth one rerun before it is believed: the
rerun refused at load 12.34 and passed.
