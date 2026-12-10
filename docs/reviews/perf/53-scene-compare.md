# Scene comparison 53: post-fix sweeps at two sizes

Lane J deliverable for `docs/plan/gpu-first-frame/briefs/lane-j-compare.md`. This lane compares the
two producers' post-fix sweeps: parity first, then medians per size with each stack's between-sweep
spread. Pre-fix artifacts are excluded from the medians and never ranked.

## Verdict

**Parity holds. The medians are rankable at 1800x1200 and 2560x1664; the 9.2 MP pair is excluded.**

```
parity: webkit fb085909640ec716385118f41dd4c0c2dc1090b0defc5514c10ecd8a777a404c
parity: metal  790b4f6864bd605145f898b4b8f7f678302d9a20d04a0399c527384555b6e222
parity: mean absolute difference 0.001 levels of 255, tolerance 2
compare: SAME IMAGE at 2026-12-10T14:03:39.834Z WebKit / 2026-12-10T14:07:04.267Z Metal

stack    size        variant    p50 med  p50 spread  p95 med  p95 spread  sweeps  frames  >16.7  >33  draws
metal    1800x1200   batched       1.71        0.01     1.76        0.29      3     900      0    0      7
webkit   1800x1200   batched       2.00        0.00     3.00        1.00      3     900      0    0      7
metal    1800x1200   unbatched     1.69        0.76     1.81        0.99      3     900      0    0   2007
webkit   1800x1200   unbatched     3.00        1.00     3.00        2.00      3     900      0    0   2006
metal    2560x1664   batched       1.51        0.44     3.46        1.82      3     900      0    0      7
webkit   2560x1664   batched       2.00        0.00     3.00        0.00      2     600      0    0      7
metal    2560x1664   unbatched     2.38        0.01     3.50        0.08      3     900      0    0   2007
webkit   2560x1664   unbatched     3.00        0.00     4.00        0.00      2     600      0    0   2006

Per-size verdict (only where the spreads do not overlap):
1800x1200 batched: metal faster by 0.28 ms between the bands (metal 1.72 <= webkit 2.00 ms)
1800x1200 unbatched: spreads overlap (webkit 2.00-4.00, metal 0.92-2.45 ms); no winner
2560x1664 batched: metal faster by 0.05 ms between the bands (metal 1.95 <= webkit 2.00 ms)
2560x1664 unbatched: metal faster by 0.61 ms between the bands (metal 2.39 <= webkit 3.00 ms)
```

Every row is inside the 16.7 ms budget; neither stack has a single counted frame over 16.7 or
33 ms. No latency column is ranked: the two stacks measure different spans, and Metal's latency
rows ran at 1800x1200/2560x1664 while its cost rows used the same two sizes here only because the
9.2 MP rows are excluded.

**Read the band gaps as direction, not margin.** WebKit's cost clock is 1 ms and its fence floor is
~1 ms, so the 0.05 ms and 0.28 ms separations are smaller than the instrument's quantum. The 0.61 ms
unbatched gap at 2560x1664 is the only one near the resolution. The 1800x1200 unbatched row is a
clear no-winner: Metal's spread is 0.76 ms on a 1.69 ms median, so the bands overlap.

## Inputs and provenance

| Artifact | What it is | Recorded time |
| --- | --- | --- |
| `webkit-scene-sweep-1,3,5.json` | 1800x1200 cost sweeps | 14:04:11Z, 14:05:43Z, 14:06:24Z |
| `webkit-scene-sweep-2,4.json` | 2560x1664 cost sweeps | 14:05:00Z, 14:06:02Z |
| `webkit-scene-parity.json` | frame-0 hash `fb08…`, raw in `$TMPDIR` | 14:03:39Z |
| `scripts/perf/gpu/metal/scene/results.json` | `sweeps[]` rows + `at`, parity record `790b…` | 14:07:04Z |
| `parity-batched-frame0.stats.json` | Metal hash sidecar (fallback) | — |

Bloom fixes landed at `13:50:00Z`; every artifact above is after it. Excluded because they predate
the fixes: `webkit-scene-cost.json` (13:39:29Z) and every `3600x2560` row in both stacks, including
Metal's single 9.2 MP sweep. They are named in the report, not compared.

## What the reader does

- **Sizes:** only `1800x1200` and `2560x1664`. WebKit's size comes from `window.backing` because its
  sweep rows carry no surface; Metal's from the row or its sweep. Anything else is not parsed into a
  comparable sample, so the 9.2 MP pair cannot leak into the table.
- **Variants:** WebKit's `kind=batched, count=2000` row and its `kind=unbatched` row; the
  500/1000/2000/8000/32000 sprite ladder is not the variant.
- **Medians:** median across that stack's sweeps per size and variant (middle for odd counts, mean of
  the two middles for even). **Spread** is max minus min of the same p50s, and separately of the
  p95s, so each row carries its own between-sweep range.
- **Verdict:** a winner only when the two median ± spread bands do not overlap; otherwise the line
  says the bands are not separable. A missing post-fix side is reported as "no post-fix median".
- **Freshness:** an artifact is ranked only when it records a run time at or after `13:50:00Z`. No
  recorded time means unprovable, which holds exactly like stale. Nothing is inferred from mtime for
  Metal, because its results file appends sweeps.
- **Parity:** SHA-256 of both full-resolution frames, each recorded hash checked against its own
  bytes, mean absolute difference over all 36,864,000 bytes, tolerance 2 inclusive. A mismatch is
  void and names the stale side instead of ranking.

## Limits

- Cost is forced-completion offscreen; fps is a ceiling, not a presented rate, and `paced` was not
  run.
- Sweeps ran at load ~4 for both stacks, so this series is far quieter than the earlier pairs, but
  no run is a quiet-machine measurement.
- WebKit used 3 sweeps at 1800x1200 and 2 at 2560x1664; Metal used 3 at each. A 2-sweep spread
  understates the range relative to a 3-sweep one.
- The 9.2 MP comparison remains unmeasured post-fix; excluding it is the instruction, not a result.

## Files

`compare.ts` (command), `sweep-verdict.ts` (parity → freshness → table → verdicts), `sweep-sources.ts`
(both layouts to samples, sizes only), `sweep-table.ts` (median, spread, table, per-size verdict),
`bundle.ts` (paths and I/O), `hold.ts` (fix epoch, stale reasons), `parity.ts` (hash, decode, MAD),
`schema.ts`, `fields.ts`, plus `verdict.ts`/`read.ts`/`table.ts`/`confounds.ts` and
`compare.test.ts` for the canonical single-pair path, `sweep.test.ts` for sweeps, `fixtures/make.ts`.

Tests: `bun test scripts/perf/scene` (14 tests, 52 assertions) covers odd/even medians, spread,
overlap vs separated bands, the ladder exclusion, row-level `at`, the 9.2 MP exclusion, and the
stale/unprovable gate.

## Reproduce

```
bun run scripts/perf/scene/compare.ts
bun test scripts/perf/scene
bun run check:lines
```
