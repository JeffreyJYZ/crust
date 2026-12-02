# batch-a gate failures — classification and fix

Branch `batch/a` at `709e709`. Four failures, all of them this batch's.

## How the baseline was established (and one trap worth recording)

Local `main` is **not** a clean base: it points at `1b626a0`, the batch's own first squashed commit,
so `git diff main...HEAD` shows only the last commit and looks almost empty. Running the four tests
against local `main` makes them all fail "the same as the branch", which reads as pre-existing and is
wrong.

The real baseline is **`origin/main` (`eef278f`)**. Measured in a throwaway worktree
(`~/dev/worktrees/crust/gate-main-probe`, detached at `origin/main`):

```
format.test.ts        4 pass / 0 fail
proofs-updater.test   1 pass / 0 fail
perf/off.test.ts      1 pass / 0 fail  (VERDICT within control spread: -0.1498us vs control 0.0085us)
```

Green before the batch, red after it. So every one of the four is a regression this batch introduced,
and none is excused as pre-existing.

| Failure | Verdict | Caused by |
| --- | --- | --- |
| `updater proof passes with a file: manifest` | test must change; code is right | `requiresPublisherKey` added to `runDownload` |
| `off is free: … overhead inside the control spread` | code right, test *harness* incomplete | `invoke.ts` gained two relative imports |
| `parseFormats > keeps the order the user gave` | test encodes removed behaviour | formats made host-only |
| `parseFormats > every listed format parses` | test encodes removed behaviour | formats made host-only |

## 1. `the updater proof passes with a file: manifest under the check URL policy`

**Verdict: the test's premise was right and stays; the proof just never opted into the new trust
gate. Code is right, test-side change.**

The failure is **not** the URL policy. The refusal the proof actually got:

```
updater   download refused: {"ok":false,"code":"invalid-arguments",
  "message":"crust: updater needs a trust root: pin updater.pubkey in crust.config.ts, or accept
  digest-only updates with updater.allowUnsigned: true…","requires":"updater.pubkey",
  "fix":"updater: { allowUnsigned: true }"}
```

That comes from `requiresPublisherKey` (`src/plugins/updater-signature.ts:115`) reached at
`src/plugins/updater-download.ts:46` — a line this batch *added*:

```
+	const trust = requiresPublisherKey(options, args);
+	if (trust !== undefined) return trust;
```

It fires **before** any fetch, so `fetchUrlFailure` never ran. `file:` is still permitted and still
the right call: `fetchUrlFailure` returns `undefined` for `file:` whenever `allowFileUrl` is true
(`src/plugins/updater-url.ts:34`), and the proof's signed half (`pinned` key) downloads over
`file://` successfully. So **`file:` stays allowed for a locally-supplied manifest**, which is the
case a test or private transport legitimately needs.

The break is narrower: the proof's `bundleUpdater` instance is deliberately **keyless**, because a
`.app` is a tree with no bytes to sign and a pinned key would refuse it for a different reason. A
keyless instance is *digest-only*, and this batch made digest-only a named opt-in. Before the batch,
absent `pubkey` was silently accepted — exactly the silence finding C was written to remove
(`src/plugins/updater-trust-root.test.ts` asserts that refusal).

**What changed:** `examples/parity-probe/proofs-updater.ts` — the `bundleUpdater` instance now passes
`{ allowFileUrl: true, allowUnsigned: true }`, with a comment naming why. The `file:` URL is
unchanged and the half that proves a pinned key *refuses* a digest-only artifact
(`bare.code === "unverified-artifact"`) still runs, so the proof now shows both sides of the boundary
rather than only the permissive one. `proofs-updater.test.ts` is untouched — it still asserts the
proof returns `true`, which is the correct assertion now that the proof matches the shipped contract.

## 2. `off is free: no extra clock read, no allocation, overhead inside the control spread`

**Verdict: not a perf result and not a control-spread flake. The test never reached an assertion.
The measurement it makes is correct and untouched.**

Evidence — identical on the branch, and it disappears at `origin/main`:

```
error: Cannot find module './event-scope.ts' from '…/.perf-baseline-43107.ts'
(fail) off is free: … [2.02ms]
```

A 2 ms failure is the tell: the real measurement takes ~2 s (5 reps × 2 × 10 000 invokes). The test
derives an uninstrumented copy of `src/bridge/server/invoke.ts` at the repo root, so **every relative
import must be rewritten to a `@/` alias** by `BASELINE_REWRITES`. This batch added two relative
imports that the table did not list:

```
src/bridge/server/invoke.ts:9:  import { type BridgePluginContext, scopedEmit } from "./event-scope.ts";
src/bridge/server/invoke.ts:10: import { refuseForeignTarget } from "./window-target.ts";
```

Both are the batch's own event-scope and target-policy fixes.

So the brief's guess was wrong in an instructive way: this is **not** load-dependent flake, and
re-running it would never have gone green. It also is not a reason to touch the assertion — the
assertion was never evaluated.

Re-run four times after the fix, at load average 5.5–7.4 (well above the 2.0 "contaminated"
threshold, so the numbers are labelled accordingly):

| run | delta | same-arm control | control spread | verdict |
| --- | --- | --- | --- | --- |
| 1 | +0.2215 µs | +0.0356 µs | 0.3294 µs | inside |
| 2 | −0.0780 µs | +0.0393 µs | 0.3674 µs | inside |
| 3 | −0.1380 µs | −0.0343 µs | 0.3248 µs | inside |
| 4 | −0.0919 µs | −0.0081 µs | 0.4051 µs | inside |

Clock reads equal in every run (`20000 / 20000 / 20000`) and `InvokeStat writes=0` against a bound
of 0, so the off path genuinely does no extra clock read and no allocation. No environmental excuse
is needed and none is offered.

**What changed:** two entries in `BASELINE_REWRITES` (`src/perf/baseline-source.ts`) —
`./event-scope.ts` and `./window-target.ts`. `src/perf/off.test.ts` is untouched.

## 3. `parseFormats > keeps the order the user gave and builds a repeated format once`

**Verdict: the test encodes behaviour the batch deliberately removed. Code is right, test must
change.**

`format.ts` changed from "any of `dmg | appimage | nsis` parses" to host-only (added in this batch):

```
+		if (value !== hostFormat(platform)) return { ok: false, error: hostError(platform, value) };
```

so on the macOS runner

```
format "nsis" cannot be built on darwin — this host can build dmg
```

and the old expectation `{ ok: true, formats: ["nsis", "dmg"] }` can never hold again. The property
the test name asserts — *order across formats* — is no longer meaningful: at most one format is ever
accepted, so the list has at most one member. Repeating it (`--format dmg --format dmg`) still means
one artefact, so deduplication survives as the real rule.

The behaviour change is intentional and documented: `CHANGELOG.md:69` ("**Breaking** for anyone
cross-building. The flag is no longer meaningfully repeatable") and
`site/app/docs/guides/package-formats/page.mdx:5`. The reason is in `format.ts:15-20`: a foreign
artefact is the local platform's binary under another name, so it looks successful and fails to exec
on the target.

**What changed:** the test now (a) passes the platform explicitly instead of relying on
`process.platform`, so it proves the same thing on the Linux and Windows runners instead of passing
on macOS by luck; (b) asserts deduplication on the host's own format; (c) asserts the foreign-format
refusal as a usage error naming what the host can build.

## 4. `parseFormats > every listed format parses`

**Verdict: same as #3 — the test's premise is exactly what the batch removed.**

It looped over all of `FORMATS` on the current host, so on macOS it hit
`format "appimage" cannot be built on darwin — this host can build dmg`. "Every listed format
parses" is false by design now.

**What changed:** split into two assertions that keep the intent without the false premise — every
format parses *on the host that can build it* (from a `HOSTS` table), and a foreign format is refused
on each of the three hosts. An unknown platform (`freebsd`) is covered too: nothing is buildable, so
both the no-flag and explicit-flag routes refuse.

## Files touched

- `examples/parity-probe/proofs-updater.ts` — `allowUnsigned: true` on the keyless bundle instance.
- `src/perf/baseline-source.ts` — two `BASELINE_REWRITES` entries for the batch's new imports.
- `src/cli/package/format.test.ts` — host-only semantics; platform passed explicitly.

Deliberately **not** touched:

- `src/cli/package/format.ts` — the code is right in both format failures.
- `src/perf/off.test.ts` — its assertion was correct; only the baseline derivation was incomplete.
- `examples/parity-probe/proofs-updater.test.ts` — still asserts the proof returns `true`, which is
  the right assertion now that the proof matches the shipped contract.

## Gate result

```
bun check             ✓ No type errors in 1,552 files
bun fmt --check       All 3 changed files are formatted
bun run check:lines   PASS  no file exceeds 200 lines
bun run test          3574 pass · 1 skip · 0 fail — 3575 tests across 617 files
```

The single skip is pre-existing (`origin/main` shows the same one skip). A `frame.p95 … REGRESS`
line appears in the suite output; it is `src/cli/perf/diff.test.ts:64` echoing a fixture through
`console.log`, not a failing assertion.

Two earlier suite runs reported `2 fail` on `format.test.ts`. Those overlapped a `git stash` used to
check whether the skip was pre-existing, so they read a reverted working tree — not a real result.
The count above is from a run with no other process in the tree.
