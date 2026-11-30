# Lane B — app-facing occlusion hold (work log)

Tree: `/Users/jyz/dev/worktrees/crust/merge-main`, branch `fix/occlusion-hold`. One tree, no worktree.
Owned files: `testing.ts`, `testing-types.ts`, `testing-args.ts`, `testing-darwin.ts`,
`testing-hold.test.ts`, `testing-gate.test.ts`; plus `testing-hold-types.ts`, added at coordinator
instruction to split `testing-types.ts` by responsibility under the 200-line cap. No commit, push,
CI watch or PR. A owns `src/platform/darwin/*` + `app-quit.ts`; C owns docs + CHANGELOG.

## Gate quoted from existing code (reused, not reinvented)

`src/plugins/core.ts:50-52` — `testingEnabled(env)` is `env.CRUST_TEST === "1"`.
`src/plugins/core.ts:59-61` — `corePluginsFor()` adds `testingPlugin` only when that is true.
`src/runtime-testing.ts:24-29` — `installTestingAdapter()` returns unless `testingEnabled()`.
The new commands inherit that namespace gate; no second gate was added.

## Surface

- `testing.hold { label: string, ttlMs?: number }` → `{ ok: true, label, ttlMs, expiresAt }`
- `testing.release { label: string }` → `{ ok: true, label, released: true }`
- `TestingCode` gains `occlusion-unavailable`, `prime-unavailable`, `duplicate-label`, `bad-request`.
- `TestingAdapter` gains optional `hold`/`release`; darwin implements them. A platform without them
  answers `not-implemented` naming the pair (`missingHold()` beside `missing()`).
- `testing-hold-types.ts` holds the hold args/results and re-exports them from `testing-types.ts`, so
  the public import path is unchanged and neither file passes 200 lines.

## Integration with lane A (no duplicated logic)

Lane A landed `holdRegistry` in `occlusion.ts` (singleton after both owners), with the pure factory
in `hold-registry.ts`. B now consumes that exact signature from `A.md:57-71`:

- `createHoldMethods(web, support)` adds only the production guard (`primeAvailable()`) and the
  window resolver, then calls `support.registry.acquire({ label, view, ttlMs, occlusion, prime })`.
  It returns A's typed result/failure verbatim, so A's exact messages and codes survive.
- `release` returns `support.registry.release(label)` verbatim, including the distinct expired
  message. TTL, duplicate detection, both holders, rollback and `expiresAt` are A's, not B's.
- `defaultHoldSupport()` reads `holdRegistry`, `primeAvailable()` and the shim lazily. Tests inject
  a real `createHoldRegistry` with isolated owners and a controlled timer — no GUI, no focus, no SPI.
- TTL constants and `holdBadTtl` are imported from `occlusion.ts`; no second copy of any message.
- `refused()` keeps adapter codes in its `CODES` set, so the hold codes survive that conversion.

## Errors

Production `occlusion-unavailable` is raised by B's guard before any send; absent selector
`occlusion-unavailable`, `prime-unavailable`, `duplicate-label`, unknown/expired `not-found` arrive
from A's registry with the contract strings. `bad-request` for label/TTL is thrown by
`requireHoldLabel`/`requireTtl` before the adapter is consulted. Gate-off `unknown-plugin` is the
bridge's own error, proved in `testing-gate.test.ts`.

## Tests

`testing-hold.test.ts` (179 lines): production refusal with no holder taken, absent WebKit selector,
absent prime with rollback, duplicate label, unknown-window label, unknown release, expired release
via a stepped TTL timer, happy path through a fake adapter (default 30 s TTL, both bits dropped).
`testing-gate.test.ts` (122 lines): gate on/off for `hold` and `release`, plus bad TTL, required
label and `not-implemented` without the pair. 15 tests pass, 49 assertions.

## Commands run / verdict

- `bun fmt <7 owned paths>` — 7 files formatted/check-clean.
- `bun check <7 owned paths>` — no type errors in 71 files.
- `bun test src/plugins/testing-hold.test.ts src/plugins/testing-gate.test.ts` — 15 pass / 0 fail.
- `bun run check:lines` — PASS, no file exceeds 200 lines (was failing on `testing-types.ts:201`).
- Full gate, commit, push, CI watch, PR — not run, per brief.
