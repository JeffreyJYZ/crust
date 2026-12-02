# `native-entry.test.ts` — timeout, not a regression

Branch `batch/a` at `52b55ac`. The failure is **environmental**: the test compiles six `bun build`
processes, and the 5 000 ms per-test default is what runs out under the gate's parallel load. The
assertion is untouched.

## What the failure actually is

`bun test` reports it as a `toBe` failure, which reads like a broken build:

```
error: expect(received).toBe(expected)
Expected: 0
Received: null
    at <anonymous> (…/native-entry.test.ts:136:28)
(fail) crust/native/<platform> > a compiled consumer embeds every adapter … [5094.20ms]
  ^ this test timed out after 5000ms.
```

`Received: null` is `Bun.spawnSync(...).exitCode` when **the spawn never returned a status** — the test
was killed at the deadline mid-build. Line 136 (`built.exitCode`) and line 146
(`bundled.exitCode`) are the two call sites, so the "failure" is the harness cutting the test off, not
`bun build` failing. Every other assertion in the test passed (69–71 of 78 `expect()` calls) before
the cut.

## The compile path did not change

| check | command | result |
| --- | --- | --- |
| test file in range | `git diff --stat eef278f..52b55ac -- src/cli/build/native-entry.test.ts` | empty |
| `src/cli/build` in range | `git diff --name-only eef278f..52b55ac -- src/cli/build \| wc -l` | `0` |
| `src/native` in range | `git diff --stat … -- src/native` | empty |
| `src/packaging` in range | `git diff --name-only … -- src/packaging` | `sidecar-copy.ts`, `sidecar-copy.test.ts` |

The test landed in `5dfe050` (2026-11-22), which `git merge-base --is-ancestor 5dfe050 eef278f`
confirms is an ancestor of the batch base — so it is not new work being measured for the first time.

`src/packaging`'s only change is a `realpath` escape guard in `copySidecars`
(`src/packaging/sidecar-copy.ts`, the `canonical.startsWith(\`${root}${sep}\`)` branch). It adds one
`realpath` per declared sidecar inside the **`crust build`** pipeline. Nothing in it is on this test's
path, and there is no cache key, no output directory and no compile flag in the diff:

```
$ git diff eef278f..52b55ac -- src/packaging | rg 'cache|outfile|outdir|compile|bundle'
… matches only the word `bundle` as a test variable name …
```

Bundle weight is unchanged where it would matter — the same `crust/native/darwin` entry bundled at
both revs:

| rev | bundle bytes |
| --- | --- |
| `eef278f` | 500 500 |
| `52b55ac` | 509 306 (+1.8 %) |

So it does not compile twice, does not compile more, and does not compile anything new.

## Measured cost of the test

Each run is `bun test src/cli/build/native-entry.test.ts` (2 tests, six `bun build` spawns).

**Alone, sequential** — both revs identical, well under the budget:

| rev | runs |
| --- | --- |
| `52b55ac` (3 runs) | 3.74 s · 3.49 s · 4.06 s |
| `52b55ac` (3 later runs) | 5.13 s · 3.23 s · 3.22 s |
| `52b55ac` (after the fix) | 4.11 s · 4.13 s · 3.94 s |

**Under contention, 5 000 ms default** — fails on *both* revs, so the batch is not the cause:

| rev | contention | result |
| --- | --- | --- |
| `eef278f` | 6 concurrent copies | 6/6 fail, `timed out after 5000ms`, 5.10–5.12 s wall |
| `52b55ac` | 3 concurrent copies | 3/3 fail, 5 023–5 031 ms |
| `52b55ac` | 6 concurrent copies | 6/6 fail, 5 094–5 105 ms |

**Under contention, budget lifted** — the work actually completes, it just takes longer than 5 s:

| rev | contention | budget | durations |
| --- | --- | --- | --- |
| `52b55ac` | 3 copies | 60 s | 5.99 · 5.80 · 6.03 s |
| `52b55ac` | 8 copies | 30 s | 7.31–8.73 s, all pass |
| `52b55ac` | 12 copies | 120 s | 15.30–16.74 s |
| `eef278f` | 12 copies | 120 s | 13.44–15.50 s |

The branch is ~1 s slower than the base at 12-way, which is inside the spread of a machine whose load
average moved between 9 and 25 during these runs — and the base **also exceeds 5 s by 3×** at that
contention, so the budget, not the branch, is the operative constraint.

**In the real gate** — `bun run test`, 3 575 tests / 617 files:

| run | budget | native-entry |
| --- | --- | --- |
| 1 (unfixed) | 5 s default | reported as the failure |
| 2 (unfixed) | 5 s default | 2 fails, this one among them |
| 3 | `--timeout 120000` | passed, never named |
| 4 (fixed) | 30 s on this file | **3 574 pass · 1 skip · 0 fail** |

Run 3 is the isolation: with the budget lifted and nothing else changed, the test passes in the full
suite. Run 4 is the shipped fix under the real gate command.

## The fix

`src/cli/build/native-entry.test.ts` — a per-test budget as the third argument to `test()`, which is
the form that survives whatever `bun run test` does:

```ts
		// Six `bun build` processes (three --compile, three --target=bun). Alone that is ~3.3 s,
		// but the gate runs 617 files in parallel and the same work measured 15.3-16.7 s with
		// twelve copies contending, so the 5 s default is what failed, not the assertion.
	}, 30_000);
```

**30 000 ms**, chosen from the measurements rather than rounded up: the worst observed cost is
16.74 s, so 30 s is ~1.8× headroom, and 30 s is already this repo's convention for tests that spawn
real work (`src/runtime-crash-guard.test.ts` uses `30_000` three times,
`src/runtime-crash-guard-identity.test.ts` and `src/runtime-sidecar-env.test.ts` the same). A CLI
`--timeout` flag was deliberately not used for the shipped fix — it would have to be passed to every
invocation of `bun run test`, including CI, and it would lift the budget for 617 files to fix one.

The assertion is unchanged: same two `test()` bodies, same 78 `expect()` calls, same six builds, same
foreign-platform scan. Only the deadline moved. A 30 s budget cannot let a real regression through —
a genuine breakage here fails in milliseconds (`exitCode` 1, missing binary, or a foreign platform
named in the bundle), not at 29 s.

## Also worth knowing (not fixed, not this batch)

Two other failures appear in the suite under `--timeout 120000` and are **unrelated**, and absent from
the fixed run:

- `--wait expires with compositing named as the blocker` (`scripts/capture-fullscreen/refusal.test.ts`)
  — Windows WebView2 runtime missing on this host.
- `shell.kill … a TERM-ignoring grandchild dies with its parent` (`src/plugins/shell-group.test.ts`)
  — 50 ms, a process-group race.

Both are pre-existing and outside this batch's files; the final gate run shows 0 fails, so they did not
recur. Recording them here only so the next reader does not mistake a re-run for a new regression.

`bunx biome check` flags `assist/source/organizeImports` on this file at **unmodified `HEAD` too** — the
repo has no `biome.json`, so bare biome applies its 80-column defaults, while the repo formatter is
`bun fmt` (`bunfig.toml`, `printWidth = 100`). `bun fmt --check src/cli/build/native-entry.test.ts`
reports `1 file is formatted`, and `bun check <file>` is clean.

## Gate

```
bun run test       3574 pass · 1 skip · 0 fail — 3575 tests across 617 files [171.09s]
bun check <file>   ✓ No type errors in 1 file
bun fmt --check    ✓ 1 file is formatted
```

Files touched: `src/cli/build/native-entry.test.ts` only (+4 lines: a three-line comment and the
`30_000` argument). No commit, no push, no GUI.
