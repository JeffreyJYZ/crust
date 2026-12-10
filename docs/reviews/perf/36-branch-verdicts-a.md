# 36: Three startup branches, verified against main

Branches: `perf/startup-floor`, `perf/startup-eval2`, `perf/startup-nav`. Main at `ea428e3e`
(`origin/main`, fetched 2026-12-10; two commits ahead of the `895f1d08` this session started
from, a docs archive and an e2e wrap test). Scratch tree: `~/dev/worktrees/crust/verify-a`, cut
from `origin/main`. Nothing was deleted, none of the branch code was pushed, and nothing was
launched: no app, no e2e, no full suite.

Method: search main for the behaviour first (API names, exported symbols, constants), read what
main has now, then merge each branch onto `origin/main` in the scratch tree with no hand
resolution.
Where the code merges, the branch's own tree was gated with `bun check`, `bun run check:lines` and
the tests that own the touched paths.

## `perf/startup-floor`: superseded

What it adds: `scripts/perf/startup-floor.ts` (`measure(label)` at line 51, `pixels(mode, waitMs)`
at line 99), `startup-floor-session.ts` (`boot`), `startup-floor-arms.ts` (`FLOOR_SEGMENTS`,
`summarizeRaw`, `OFFSCREEN`), `startup-floor-native.ts`, `startup-floor-pair.ts`, the C unit
`startup-floor.c`, 69 sample JSONs and `docs/reviews/perf/12-startup-floor.md`. The probe loads
the prebuilt shim, brings AppKit up, builds one window and webview, loads one URL and pumps, with
`finish: false, menu: false`.

What main has:

- The floor arm itself: `scripts/perf/startup-bare.ts` `measure(armName, label, options)` line 45,
  and `scripts/perf/startup-bare-arms.ts` whose comment (lines 23 to 25) states "The floor is
  bare-inline; every later arm is a delta over it". `startup-bare.c` builds the window with no
  finish and no menu, the same stripped path the branch's floor measures.
- The paired comparison: `scripts/perf/startup-budget.ts` `measure(runs, floor = BARE_ARM, keep)`
  line 74, with `BARE_ARM` and `LEGACY_BARE_ARM` pinned in `startup-bare-arms.test.ts` lines 8
  and 14. The pairing and ordering policy lives in `startup-budget-plan.ts`.
- The pixel proof: `scripts/perf/startup-first-show.ts` (head comment: the launch finish deferred
  exactly as the runtime defers it, then the window server's own composited pixels),
  `startup-first-show-pixels.ts` `summarizeRaw` line 42 and `PAGE_BG` line 14,
  `startup-first-show-native.ts` `first_show_title_done` line 10. These are the same colours the
  branch's pixel table reports.
- The shipped conclusion: `src/app-loop.ts` line 43 `finishAtFirstWindow: true`, read in
  `src/platform/darwin/platform.ts` line 76 (`if (!this.#finishAtFirstWindow) finishAppKit(...)`).
- The record: `docs/reviews/perf/12-startup-floor.md` is byte-identical to the branch's copy
  (`diff` of the two blobs is empty), so the durable result is already on main.

Merge onto main: automatic, no conflict, 75 files added (the six scripts, the C unit and the 69
JSON samples), because the only other file is the record main already has.

Verdict: superseded. Main answers the same question with `startup-bare` (`bare-inline` is the
floor) and proves the composited pixels with `startup-first-show`, and main implements the
launch-order conclusion in `app-loop.ts` and `platform.ts`. The branch's six scripts are a second
instrument for the same measurement.

What main would gain or lose: nothing in shipped behaviour. The one real gap is a reference, not
a behaviour: main's record's Reproduce section runs `bun scripts/perf/startup-floor.ts pair` and
`... pixels`, and that file exists only on the branch, so the record cannot be reproduced as
written on main. Reconcile the record and the scripts, either by landing the scripts or by
pointing Reproduce at `startup-bare.ts` and `startup-first-show.ts`. As code, merging the branch
would add 75 files no main script imports.

## `perf/startup-eval2`: superseded

What it adds: `scripts/perf/startup-eval2.ts` and `startup-eval2-analysis.ts` (compiled module
evaluation attribution, `analyse`, `summarizeRun`), `src/platform/darwin/preflight-features.ts`
(`PANEL_PREFLIGHT` line 18, `CURSOR_PREFLIGHT` line 44, `WINDOW_STATE_PREFLIGHT` line 61,
`WINDOW_CHROME_PREFLIGHT` line 74), `requirePreflight` and its `checkedGroups` cache in
`preflight.ts` (line 175 in the branch), the darwin factory import in `app-loop.ts`,
`src/app-loop-darwin-import.test.ts`, and `src/platform/darwin/preflight.test.ts`.

What main has:

- The record with the corrected reading and the decision:
  `docs/reviews/perf/20-startup-eval2.md` line 163 `## Why this is not merged`, and line 171
  "the headline span is a fixture artifact, is the durable result". Its gate list and the
  measured sizes are in that file: 224 to 185 modules before entry (17 percent), about 0.05 ms of
  self time (0.367 to 0.318 ms), and about 0.07 ms warm for the deferred preflight groups.
- The shipped preflight: `src/platform/darwin/preflight.ts` `PREFLIGHT` line 160 checks every
  selector at launch, including the panel, cursor, window state and chrome selectors the branch
  moves out. `rg requirePreflight src` on main returns nothing, so main deliberately has no
  first-use check path.
- The barrel import the branch changes is still there: `src/app-loop.ts` line 33
  `const darwin = await import("@/platform/darwin")`. Main's related work (`d11e5f9b`, #195)
  moved the shim symbol table to `shim-instance.ts`, which is a different path, not this one.

Merge onto main: the code applies cleanly. The only conflict is add/add on
`docs/reviews/perf/20-startup-eval2.md`, because main and the branch both add it with different
content. No hand resolution was attempted.

Gates on the branch's own tree (`d7eccb9b`): `bun check` reports no type errors in 1,808 files;
`bun run check:lines` passes; `src/app-loop-darwin-import.test.ts` plus
`src/platform/darwin/preflight.test.ts` run 7 tests, 7 pass, 0 fail.

Verdict: superseded. Main carries the newer record, and the branch's own published conclusion is
that the change is not worth a first-send mechanism in the shipped path. The code is real
(deferred feature preflights, factory import), but it is exactly what main measured and declined.

What main would regress: the docs. `origin/main:docs/reviews/perf/20-startup-eval2.md` contains the
fixture-artifact correction and the `## Why this is not merged` section; the branch's copy has
neither (`rg` for "not merged", "fixture artifact" and "Headline correction" returns nothing on
the branch blob). Merging the branch would replace the corrected record with the earlier draft, 15
insertions against 36 deletions. The code half would add deferred preflight groups and the factory
import for about 0.07 ms warm, which is the trade main already refused.

## `perf/startup-nav`: mergeable, not superseded

What it adds:

- A per-bridge, per-label document plan: `src/bridge/server/document-response.ts`
  `PLANS_PER_BRIDGE` line 25 and `documentPlans` line 26, `buildPlan` and `planFor`. The markup
  around the nonce is split once per label and each response joins the parts with its own nonce,
  so `stampInlineScripts` and `injectBootstrap` run once per label instead of once per request.
- One resolve of the document: `src/bridge/server/assets.ts` `documentBody`, replacing
  `hasDocument` plus a second `assetText` lookup. `src/bridge/server/handler.ts` on the branch
  resolves it once (line 81 `const document = await documentBody(options)`) and passes it into
  `serveDocument`.
- A cached asset root: `assets.ts` `canonicalRoot`, a `WeakMap<StartBridgeOptions, Promise<string>>`
  so `canonical(resolve(options.root))` is not a realpath per asset request.
- Lazy binary assets in the generated module: `src/cli/build/assets.ts` `assetsModuleSource` emits
  a self-replacing getter per binary asset instead of `decode(...)` at module load, measured in
  `src/cli/build/assets.test.ts` about 4.6 ms per MB of base64.
- The route and response split out to `document-route.ts` (`serveDocument`, `DocumentRequest`)
  and `document-response.ts`, keeping `handler.ts` and `assets.ts` under the line cap.
- `scripts/perf/startup-nav.ts` and `startup-nav-bench.ts`, the server-side attribution probe.

What main has:

- The one-request navigation, in a different shape: `src/app-windows.ts` `windowUrl` lines 58 to
  60 mint a per-document token through `bridge.mintPageToken(effectiveLabel)`, and
  `src/bridge/server/types.ts` line 22 declares `mintPageToken?(label?: string): string`. This is
  pinned by `src/bridge/server/document-single-request.test.ts`, whose head comment says the
  first GET serves the document directly and the seed never rides on the navigation URL. The
  branch lacks that test file.
- The record: `docs/reviews/perf/12-startup-navigation.md`, which says the first navigation now
  issues one request, the body is copied once, a route resolves its document once and binary
  assets decode on first request.

So the mint half of the branch is already on main under another name, and the branch's
`mintDocument` field in `BridgeTarget`, its `runtime.ts` wiring and its `openWindows` target are a
duplicate of `mintPageToken`.

Merge onto main: one content conflict, `src/bridge/server/types.ts`, because main declares
`mintPageToken?` at line 22 and the branch declares `readonly mintDocument?` at line 32. Every
other file auto-merges. No hand resolution was attempted.

Gates on the branch's own tree (`10300987`): `bun check` reports no type errors in 1,741 files;
`bun run check:lines` passes; `src/bridge/server/document-inline.test.ts`,
`src/bridge/server/csp-nonce.test.ts`, `src/bridge/document-token.test.ts` and
`src/app-windows.test.ts` run 33 tests, 33 pass, 0 fail; `src/cli/build/assets.test.ts` runs 4
tests, 4 pass.

Verdict: mergeable for the document and asset half, superseded for the mint half. Main lacks the
plan cache, `documentBody`, `canonicalRoot` and the lazy asset getter; the symbols above are the
proof. Main has the one-request behaviour through `windowUrl` and `mintPageToken`, so the branch's
mint plumbing should be dropped rather than merged.

What main would regress: if the branch were merged as-is, `src/app-windows.test.ts` on the branch
expects `openWindows` to mint through `mintDocument` and the window URL to read
`token=doc-main`. Main's `windowUrl` reads `mintPageToken` and ignores a target token, and the
branch's fake bridge has no `mintPageToken`, so main's `windowUrl` would fall back to the seed and
that expectation would fail. The safe landing keeps main's `windowUrl` and `mintPageToken`, drops
the branch's `mintDocument`, `runtime.ts` and `openWindows` changes, and takes
`document-response.ts`, `document-route.ts`, `documentBody`, `canonicalRoot`,
`assetsModuleSource` and the two perf scripts.

Nothing here was deleted or pushed beyond this document.
