# Lane A — platform hold, owners, TTL, release paths

## What changed

- `src/platform/darwin/occlusion.ts` — kept both ref-counted owners unchanged; added the facade for
  the hold surface. It imports `createHoldRegistry` and builds the one process-wide `holdRegistry`
  **after** `occlusionOwner`/`primeOwner` are declared, and re-exports the factory, types, TTL
  constants and named refusal messages. The re-export is hoisted, so the registry module itself must
  never read an owner at module scope (see the TDZ fix below).
- `src/platform/darwin/hold-registry.ts` (added; beyond the brief's file list) — the registry factory.
  `acquire` takes `{ label, view, ttlMs, occlusion, prime }`, mints one distinct `Symbol` per label per
  owner, inverts the NSWindow setter the way `snapshot-take.ts:86` does, and registers one TTL timer.
  `release`, `releaseAll`, `releaseView` and `labels` are idempotent; `drop` clears the timer and lets
  each owner send the restore only when it loses its last holder. TTL, duplicate label, unknown and
  expired labels, bad TTLs, and both partial-acquire rollbacks have named codes/messages. TTL is an
  integer in `1..600000`, default `30000`; no infinite hold is expressible.
- `src/platform/darwin/snapshot.ts` — re-exports the hold constants and message builders beside the
  capture refusal constants, so the contract's documented import path is real. `takeSnapshot` and its
  `done()` ordering were left untouched; the capture path still restores both bits on every terminal
  path.
- `src/platform/darwin/window-adapter.ts` — `close` resolves the view before sending `-close`, then
  calls `holdRegistry.releaseView(view)` and `holdRegistry.release(label)`. Both are no-ops when
  nothing is held, so close outside a command cannot leak a holder.
- `src/app-quit.ts` — `finishQuit` calls `holdRegistry.releaseAll()` in the `before-quit` phase,
  ahead of `will-quit`, the flushes and `platform.quit()`.
- `src/platform/darwin/occlusion-owner.test.ts` — back to its original 94 lines; no hold tests.
- `src/platform/darwin/hold-registry.test.ts` (added; beyond the brief's file list) — six hermetic
  tests with isolated fake owners and a stepped clock: both bits held for the whole TTL, capture
  inside a hold sending nothing, TTL expiry + expired-message + re-hold, duplicate label, both
  rollback paths, bad TTLs/unknown label, overlapping holds and `releaseView`/`releaseAll`. No GUI,
  no window activation, no `probe-run` needed.

## Files added beyond the brief's list

Both are new under `src/platform/darwin/` so they cannot overlap lane B's `src/plugins/*` set:

- `src/platform/darwin/hold-registry.ts` — split out to keep `occlusion.ts` under the 200-line cap.
  `bun fmt` expands the long string literals, so keeping the registry in `occlusion.ts` measured 228
  lines after formatting.
- `src/platform/darwin/hold-registry.test.ts` — split out for the same cap; keeping the hold tests in
  `occlusion-owner.test.ts` measured 272 lines.

## TDZ defect reported by lane C — cause and fix

Observed: `hold-registry.ts:140 Cannot access 'occlusionOwner' before initialization`.

Cause: a direct two-module cycle, **not** one through `snapshot-take.ts`/`snapshot.ts`. `occlusion.ts`
ends with `export { ... } from "./hold-registry.ts"`; re-exports are hoisted, so Bun evaluates
`hold-registry.ts` before `occlusion.ts`'s body. `hold-registry.ts` then read `occlusionOwner` at
module level (its `holdRegistry` singleton) before that `const` had been initialised.

Fix: move the singleton to `occlusion.ts`, the module that owns the owner state, and place it after
the owner declarations. `hold-registry.ts` is now a pure factory whose only import from
`occlusion.ts` is `import type` (erased at runtime), so the hoisted re-export has no value dependency
to evaluate first. No `let` or lazy accessor was added; no state moved out of its owning module.

## Seam for lane B

- Import `holdRegistry`, `HOLD_DEFAULT_TTL_MS`, `HOLD_MAX_TTL_MS`, `HOLD_PRODUCTION_UNAVAILABLE`,
  `HOLD_OCCLUSION_UNAVAILABLE`, `HOLD_PRIME_UNAVAILABLE`, `holdBadTtl`, `holdDuplicateLabel`,
  `holdNotFound`, `holdExpired`, `createHoldRegistry`, `HoldDeps`, `HoldRequest`, `HoldFailure`,
  `HoldRegistry` from `@/platform/darwin/occlusion.ts` (or `snapshot.ts` for the messages).
- `holdRegistry.acquire({ label, view, ttlMs, occlusion, prime })` returns
  `{ ok: true, label, ttlMs, expiresAt }` or `{ ok: false, code, message }` with codes
  `bad-request | duplicate-label | occlusion-unavailable | prime-unavailable`. Lane B owns the
  production guard (`primeAvailable()`), the label/TTL argument readers, and the
  `TestingAdapter` type; `occlusion-unavailable` here means the WebKit selector is absent.
  `prime` is the raw NSWindow setter — the registry inverts it.
- `holdRegistry.release(label)` returns `{ ok: true, label, released: true }` or
  `{ ok: false, code: "not-found", message }`, with a distinct expired message. These object shapes
  are the `TestingFailure` envelope inputs; no code is thrown by the registry.

## Commands and verdicts

| command | verdict |
| --- | --- |
| `bun fmt <the eight owned/touched files>` | all formatted, `bun fmt --check` -> `All 8 files are formatted.` |
| `bun check -- src/platform/darwin/occlusion.ts src/platform/darwin/hold-registry.ts src/platform/darwin/hold-registry.test.ts src/platform/darwin/snapshot.ts src/platform/darwin/snapshot-take.ts src/platform/darwin/window-adapter.ts src/app-quit.ts` | `✓ No type errors in 376 files` |
| `bun test src/platform/darwin/occlusion-owner.test.ts src/platform/darwin/hold-registry.test.ts src/platform/darwin/snapshot-occlusion.test.ts` | `24 pass / 0 fail`, `109 expect() calls` |
| `bun -e 'await import("./src/platform/darwin/hold-registry.ts"); console.log("hold-registry import ok")'` | `hold-registry import ok` |
| `bun run check:lines` | FAIL on `src/plugins/testing-types.ts` (201 lines) — lane B's file, edited concurrently; every lane A file is at or under 200 (max 187) |
| full gate, commit, push, CI watch, PR | not run, per brief |

One test expectation was corrected during the loop: when the private selector is absent the owner
still sends once to discover that, so the fake records `on:7` before declining the holder. That was
a wrong expectation in the new test, not a registry defect.

## Compiled-bundle guard (second defect, from the e2e lane)

Measured refusal: `{"ok":false,"code":"occlusion-unavailable","message":"crust: testing.hold:
harness-only occlusion hold is unavailable in a production bundle; no hold was started"}` from a
real built bundle with `NODE_ENV=development` and `CRUST_TEST=1`.

Cause: `primeAvailable()` at `src/platform/darwin/snapshot.ts:76-79` used
`existsSync(join(import.meta.dir, "shim", "10_prelude.c"))`. In a compiled binary `import.meta.dir`
is `/$bunfs/root`, so this is false even though the C sources travel as text assets in the binary
(`src/platform/darwin/snapshot-unit.ts:18-25`, where five `.c` files are `with { type: "text" }`
imports and `snapshotSource` concatenates them).

Real shippability signals, both already in code (nothing invented):
- `NODE_ENV=production` is the hard refusal — `src/platform/darwin/snapshot.ts` `primeAvailable()`
  and `src/platform/darwin/shim-audit.ts:42` `shimAuditAvailable()`.
- `CRUST_TEST=1` is the harness gate — `src/plugins/core.ts:50-52` `testingEnabled()`, so a bundle
  without it registers no `testing` namespace and installs no adapter (`src/plugins/testing-gate.test.ts:27-29`).
  Signing is **not** the signal: `scripts/occlusion/proof.ts:67-77` builds ad-hoc-signed bundles and
  drives them as harnesses.

New predicate, in `src/platform/darwin/shim-availability.ts` (added; a darwin file, no lane overlap):
`shimSourcesAvailable({ production, onDisk, embedded, harness })` refuses production first; then
accepts a source checkout on disk; otherwise requires **both** the embedded prime C asset and the
harness gate. `snapshot.ts` feeds it `snapshotSource.includes("crust_shot_prime_available")`, which
is true from the static text import, plus the two env signals. A source checkout still works without
`CRUST_TEST` so `window.capture { prime: true }` keeps its existing unit-test behaviour; a compiled
app with no `CRUST_TEST` is the shipped shape and is refused.

Codes/messages: **one code, two messages**, unchanged from the contract. Both "genuinely shipped"
and "private selector absent" answer `occlusion-unavailable`, because both mean the harness-only
private path cannot be used; `HOLD_PRODUCTION_UNAVAILABLE` says "production bundle" while
`HOLD_OCCLUSION_UNAVAILABLE` says the WebKit selector is absent. Lane B's
`createHoldMethods` maps `!support.available` to the production message, and the registry maps a
failed `occlusionOwner.acquire` to the selector message; neither code changed.

New hermetic test: `src/platform/darwin/shim-availability.test.ts` (added; darwin only) covers
embedded assets + `CRUST_TEST=1` allowed, shipped shape refused with the production message, nothing
reachable refused, gate unset refused in a compiled app, production refused with every source
present, and a source checkout allowed without the gate.

Additional verdicts (after the predicate fix):
- `bun test` on the five hermetic darwin files — `43 pass / 0 fail`, `149 expect() calls`.
- `bun check --` on the eight touched darwin/app files — `✓ No type errors in 378 files`.
- `bun run check:lines` after lanes settled — `PASS no file exceeds 200 lines` (lane B's
  `testing-types.ts` was split by its own lane, not by me).
- `bun run e2e:occlusion` — run twice, both times the same shape; lane D's files were read and run,
  never edited:

  | arm | observed |
  | --- | --- |
  | A | `frames=0 beats=4 in 1300ms`, `hasFocus()=false`, never fronted, pointer still — stalled as designed |
  | B | hold `{"ok":true,"label":"main","ttlMs":9000}` then `frames=70 beats=11 in 1201ms` (run 1), `frames=68 beats=11 in 1201ms` (run 2), against a minimum of 20 — the compiled harness hold works |
  | C | no numbers: `INCONCLUSIVE arm C did not finish inside 15 s` in both runs; build, binary, codesign and arms A/B all PASS |

  The C timeout is a harness budget issue, not a red finding and not a defect in lane A. The driver
  spends 300 + 900 + 300 + 900 + 5000 + 1700 + 900 + 5000 = 15 000 ms before its final report:
  `scripts/occlusion/constants.ts:15` sets `LAUNCH_TIMEOUT_MS = 15000`, while
  `scripts/occlusion/fixture/page.ts:89` and `:104` each await `window.capture` on a released bit,
  and `src/platform/darwin/snapshot.ts:54` gives each unanswered capture a 5000 ms budget. Startup
  and invoke overhead push that past the ceiling. Raising the e2e budget or shortening the two
  capture waits is lane D's call; I did not touch the file or its assertions. No assertion failed —
  every check that ran was PASS, including `B hold progresses` and `B never fronted`.
