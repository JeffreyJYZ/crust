# App-facing occlusion hold — contract (decided 2026-11-30)

Read-only contract lane. No code, branch, commit or test run. Every claim carries `file:line`.

## 1. Bug restated from code

`window.capture`'s two private overrides are scoped to one capture: both holders are minted at
`src/platform/darwin/snapshot-take.ts:54,56`, acquired at `:79,87`, and released in `done()` at
`:103-109` — which every terminal path calls, including refusal, throw, non-start and timeout
(`:88,146,151-169`). Nothing app-facing holds either bit across a run. The ref-counted owners exist
(`src/platform/darwin/occlusion.ts:71` `occlusionOwner`, `:83` `primeOwner`) and the harness-only
holders exist but are unexported (`src/plugins/testing-live-occlusion.ts:11-29`,
`src/plugins/testing-live-prime.ts:25-37`, `src/cli/perf/launch.ts:96-108`), so a driver starting a
packaged app with `testing.activation: "none"` has no long-lived owner to acquire. WebKit suspends
the display link (`src/cli/perf/perf-native.c:31-42`) and the driver's rAF poll dies. The prime
measurement stays load-bearing: a never-composited window reports `occlusionState` 8192 and the
private selector flips it to 8194 (`src/platform/darwin/shim/126_snapshot_prime.c:6-12,30-37`).

## 2. Surface decision — ONE surface, a `testing` command pair

**Chosen:** `testing.hold` + `testing.release`. No `crust.config.ts` key at all.

- The `testing` namespace is registered only under `CRUST_TEST=1`
  (`src/plugins/core.ts:50-52,59-61`), deliberately not by config key: "a `testing` key would ship
  inside the app's own `crust.config.ts` and become a setting somebody could leave on"
  (`src/plugins/core.ts:18-20`, `src/plugins/testing.ts:9-13`). A command pair inherits the gate:
  a shipped bundle has no `testing` handler, answers `unknown-plugin` (`src/plugins/core.ts:16-17`,
  `src/bridge/errors.ts:9,23`), and no adapter is installed (`src/runtime-testing.ts:20-29`).
- Commands spread into the plugin's `commands` object (`src/plugins/testing.ts:44-55`) and are typed
  in `TestingCommands` (`src/plugins/testing-types.ts:160-169`): the existing registration shape.
- A config key would widen `v.only(testing, "testing", ["activation"])`
  (`src/config/validate-testing.ts:11-16`) and `TestingConfig` (`src/config/types-testing.ts:13-17`),
  turning a harness-only capability into a declarable shipped setting.

**Runner-up:** a `testing.hold` key under `CRUST_TEST=1`, optionally backed by a config default.
**One reason it lost:** it makes a private-SPI hold expressible in the app's own config, which is
exactly the leak the gate's env-var design exists to prevent (`src/plugins/core.ts:18-20`).

## 3. Exact API

| command | args | success answer |
| --- | --- | --- |
| `testing.hold` | `{ label: string, ttlMs?: number }` | `{ ok: true, label, ttlMs, expiresAt }` |
| `testing.release` | `{ label: string }` | `{ ok: true, label, released: true }` |

- `label` is **required** and must be a non-empty string on both commands. Other `testing` commands
  default an absent label to the first open window (`src/plugins/testing-types.ts:40-43`), but here
  the label is the registry key for a long-lived holder and for release, so there is no default.
  Read it with the same defensive rule as `labelOf` (`src/plugins/testing-args.ts:35-45`).
- `ttlMs` is milliseconds, an integer in `1..600_000` (10 minutes), default **30_000**. 30 000
  matches the namespace's existing liveness budget `EVAL_TIMEOUT_MS`
  (`src/plugins/testing-eval-queue.ts:43`); 600 000 is a finite hard ceiling, so no infinite hold is
  expressible. `0`, negative, non-integer, `NaN`, `Infinity` and out-of-range are `bad-request`,
  never clamped (the `window.create` size rule at `src/plugins/window-args.ts:119-128` is the model).
- A second `hold` on an **active** label answers `duplicate-label`; it does not extend, replace or
  re-key the first hold. Once the first hold has expired or been released its entry is gone, so the
  same label can be held again.
- `release` on a label that was never held answers `not-found`; `release` on a label whose hold
  expired and was auto-released answers `not-found` with a message that says it expired. Both are
  defined answers, never silent no-ops.
- The answer is a typed `TestingFailure` value (`src/plugins/testing-types.ts:30-38`), the same
  envelope every `testing` command returns, not a thrown error. Extend `TestingCode`
  (`src/plugins/testing-types.ts:27`) with `occlusion-unavailable`, `prime-unavailable` and
  `duplicate-label`; `not-found`, `bad-request` and `unknown-plugin` already exist in the code sets
  (`src/plugins/testing-types.ts:27`, `src/bridge/errors.ts:5-17`).

## 4. Errors — exact code and message, and who raises it

| case | code | message | raised by |
| --- | --- | --- | --- |
| Production bundle / no shim sources | `occlusion-unavailable` | `crust: testing.hold: harness-only occlusion hold is unavailable in a production bundle; no hold was started` | `hold` in `src/plugins/testing-darwin.ts` (adapter), after `primeAvailable()` (`src/platform/darwin/snapshot.ts:61-64`) |
| `_setWindowOcclusionDetectionEnabled:` absent | `occlusion-unavailable` | `crust: testing.hold: unsupported WebKit _setWindowOcclusionDetectionEnabled: is absent on this macOS; no hold was started` | same `hold`, when `occlusionOwner.acquire(...)` returns false (`src/platform/darwin/occlusion.ts:36-48`, `src/platform/darwin/snapshot-take.ts:69-82`) |
| `_setOcclusionStateIsVisible:` absent | `prime-unavailable` | `crust: testing.hold prime-unavailable: the harness-only composited-bit override cannot be used here; no hold was started` | same `hold`, when `primeOwner.acquire(...)` returns false (`src/platform/darwin/occlusion.ts:83`, `src/platform/darwin/snapshot-take.ts:83-91`) |
| Gate off (`CRUST_TEST` unset) | `unknown-plugin` | bridge's namespace error, naming `testing` | `corePluginsFor` never registers the namespace (`src/plugins/core.ts:59-61`); `src/bridge/errors.ts:9,23` |
| Bad label | `bad-request` | `crust: testing.hold: "label" must be a non-empty string when given, got ${JSON.stringify(label)}` | `labelOf` in `src/plugins/testing-args.ts:35-45` |
| Bad `ttlMs` | `bad-request` | `crust: testing.hold: "ttlMs" must be an integer in 1..600000, got ${JSON.stringify(ttlMs)}` | argument reader in `src/plugins/testing.ts` |
| Active duplicate label | `duplicate-label` | `crust: testing.hold: a hold labelled ${JSON.stringify(label)} is already active; release it first or pick another label` | hold registry in `src/platform/darwin/occlusion.ts` |
| Release of unknown label | `not-found` | `crust: testing.release: no hold labelled ${JSON.stringify(label)}` | release registry in `src/platform/darwin/occlusion.ts` |
| Release of expired label | `not-found` | `crust: testing.release: hold ${JSON.stringify(label)} has expired and was already released` | same release registry |

Honesty rules: the production guard runs **before any private send**, as `prime` does
(`src/platform/darwin/snapshot-take.ts:57-67`); a failed `hold` releases any holder it already took
before answering, as the prime failure releases the occlusion holder at
`src/platform/darwin/snapshot-take.ts:88`; no code path answers success without both bits actually
held. `src/plugins/testing-args.ts:64-69` shows how an adapter code is kept rather than flattened to
`handler-error`; the hold's codes must survive that conversion.

## 5. Owner decision — reuse BOTH existing owners, no third

A labeled hold acquires one holder on `occlusionOwner` (WebKit's
`_setWindowOcclusionDetectionEnabled:` → disabled) and one on `primeOwner` (NSWindow's
`_setOcclusionStateIsVisible:` → set), each with a distinct `Symbol` per label, stored in the hold
entry so release is exact.

- `occlusion.ts:70-83` already separates the two setters into two owners with one shared ref-count
  rule; a third owner would split the count and let a capture restore a bit under a live hold.
- `snapshot-take.ts:79-90` acquires on those same owners; `:103-109` releases them. A capture racing
  a long hold therefore only raises the count and its `done()` lowers it — only the last holder out
  sends the restore (`occlusion.ts:43-57`), so the hold is never undone by a capture. The perf
  harness already relies on this exact behaviour (`src/cli/perf/launch.ts:96-108`).
- `occlusion.ts:42` makes re-acquiring the same holder a no-op, which is what a per-tick re-assert
  needs; `occlusion.ts:59-63` `reassert` and `src/plugins/testing-live-occlusion.ts:22-24` are the
  model for keeping the disable alive across a visibility change.

## 6. Compositing — the hold includes prime and keeps the bit up itself

Neither bit alone is sufficient, so the contract does **not** require the caller to pass `prime`
alongside the hold, and does **not** require a capture to wake the view:

- The occlusion hold stops WebKit suspending rAF for a non-frontmost view
  (`src/plugins/testing-live-occlusion.ts:2-5`, `src/cli/perf/perf-native.c:31-42`).
- A never-composited view still never calls the eval completion handler without the composited bit
  (`src/plugins/testing-live-prime.ts:1-9`, `src/platform/darwin/shim/126_snapshot_prime.c:6-12`).
- So one `testing.hold` takes both and holds them for its whole TTL; the bit stays up until release,
  not until the next capture. A `window.capture { prime: true }` racing the hold is harmless because
  of the shared ref count (section 5).

## 7. Release paths — every terminal path, no leak

The hold registry owns a `release(label)` and `releaseAll()`; both release the two exact holders
and clear the entry idempotently (`occlusion.ts:49-57` is a no-op for an unknown holder).

1. **TTL expiry** — one timer per hold, cleared on explicit release; fires `release(label)`.
2. **Explicit release** — `testing.release`.
3. **Window close** — release the hold for that label at the one platform close path
   `src/platform/darwin/window-adapter.ts:89-90`, which every `window.close` command reaches, so a
   close outside the command cannot leave a holder behind either.
4. **App exit** — `releaseAll()` from `finishQuit`'s `before-quit` phase, ahead of `platform.quit()`
   (`src/app-quit.ts:16-25`).
5. **Refused or failed command** — guard before any send (`section 4`); a partial acquire is rolled
   back as at `src/platform/darwin/snapshot-take.ts:88`.
6. **Gate off** — no hold can exist: namespace absent (`src/plugins/core.ts:59-61`) and adapter not
   installed (`src/runtime-testing.ts:24-29`).

The darwin adapter is the seam: extend `TestingAdapter` (`src/plugins/testing-types.ts:15-23`) with
an optional hold/release pair implemented in `darwinTestingAdapter`
(`src/plugins/testing-darwin.ts:160-184`), installed at `src/runtime-testing.ts:24-29`. A platform
without it answers `not-implemented`, naming the pair, exactly as `missing()` does today
(`src/plugins/testing-args.ts:20-32`).

## 8. CHANGELOG heading while `package.json` is `0.2.28`

Write **`## [0.2.29]`**, not `## [0.2.28]`.

- `package.json:3` is `0.2.28`; the release level defaults to `patch`
  (`scripts/release.ts:29-31`), so `version = nextVersion(manifest.version, level)` at
  `scripts/release.ts:45-50` is `0.2.29`.
- The gate calls `missingEntry(changelog, version)` and stops if it is missing
  (`scripts/release.ts:52-59`). The rule it enforces, quoted from
  `scripts/release/changelog.ts:25-28`: `CHANGELOG.md has no "${sectionHeading(version)}" section — write it before tagging`.
- `sectionHeading(version)` is `## [${version}]` (`scripts/release/changelog.ts:10-12`), matched
  as an exact version, not a prefix (`scripts/release/changelog.ts:15-23`). `check:changelog` also
  requires the current `0.2.28` section (`scripts/check-changelog.ts:43`), which already exists at
  `CHANGELOG.md:7`. One bullet per user-visible change, naming symptom and change, not a PR number.

## 9. Docs to update in the same commit

- `site/public/SKILL.md:450-455` — add `testing.hold` / `testing.release` beside the one-capture
  opt-ins and make the `occlusion-unavailable` claim there literally true in code. `:457-463` stays
  the prime explanation; note the hold already includes prime.
- `site/app/docs/reference/api-testing/page.mdx:7-9` (gate) and `:41-52` (command table) — the
  primary page for a `testing.*` command; add both commands and a bounded-TTL paragraph.
- `site/app/docs/reference/api-window/page.mdx:55,61` — correct the capture's `handler-error`
  wording to the named `occlusion-unavailable` code if lane A also fixes that path.
- `CHANGELOG.md` — the `## [0.2.29]` section from section 8.

## 10. Three disjoint lane file sets (proposal, not implemented)

**A — platform hold, owner wiring, TTL, release paths, unit tests.** No new owner; wire both
existing ones.
- `src/platform/darwin/occlusion.ts`
- `src/platform/darwin/occlusion-owner.test.ts`
- `src/platform/darwin/snapshot-take.ts` (surface the real `occlusion-unavailable` code)
- `src/platform/darwin/snapshot-occlusion.test.ts`
- `src/platform/darwin/snapshot.ts` (named hold error constants beside `:43-54`)
- `src/platform/darwin/window-adapter.ts` (close path)
- `src/app-quit.ts` (releaseAll on before-quit)

**B — app-facing surface, production refusal, error names, refusal tests.**
- `src/plugins/testing.ts`
- `src/plugins/testing-types.ts`
- `src/plugins/testing-args.ts`
- `src/plugins/testing-darwin.ts`
- `src/plugins/testing-hold.test.ts` (new)
- `src/plugins/testing-gate.test.ts`

**C — docs and CHANGELOG only.**
- `site/public/SKILL.md`
- `site/app/docs/reference/api-testing/page.mdx`
- `site/app/docs/reference/api-window/page.mdx`
- `CHANGELOG.md`

A and B are disjoint as drawn: A owns the platform registry, the close/quit hooks and the capture
code; B owns the plugin namespace, its types, its argument reader and the darwin adapter's command
methods. The only conceptual seam is the optional hold/release pair on `TestingAdapter`
(`src/plugins/testing-types.ts:15-23`), which is a **type in B** and an **implementation in
`src/plugins/testing-darwin.ts`, also in B**; A supplies the registry functions the adapter calls
from `src/platform/darwin/occlusion.ts`. No file needs two writers, so no overlap lane is required.
If a lane must cross into another's set, that lane reports the exact `file:line` to the coordinator
rather than editing it.
