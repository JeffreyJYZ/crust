# Branch verdicts, batch C

Scope: seven branches compared against `origin/main` at `554d69e1`, read only, in a worktree at `~/dev/worktrees/crust/verify-c` with `node_modules` symlinked. No app launched, no e2e, no full suite. Nothing was deleted and nothing was pushed except this document.

Verdicts are decided by symbol, never by filename, because the darwin shim was split into numbered units and then consolidated back to unprefixed names. Every branch below is superseded: main does the same work, and in four cases main's version is the later, stronger one.

## Verified on main before the per-branch reading

- `bun check`: no type errors in 1,844 files.
- `bun run check:lines`: pass, no file exceeds 200 lines under `src`, `scripts`, `examples`, `site`, `templates`.
- `bun test scripts/space-probe.test.ts src/platform/darwin/space-guard.test.ts src/platform/darwin/space-target.test.ts src/boot-marks-lazy.test.ts src/native-source.test.ts src/platform/darwin/browser-navigation.test.ts src/platform/darwin/snapshot-unit.test.ts`: 55 pass across 7 files, 0 fail, 124 assertions.

## `feat/space-probe-probe`

Verdict: superseded.

The three pure modules are on main byte for byte, relocated from `scripts/` into the platform tree:

- `src/platform/darwin/space-displays.ts` exports `readDisplays` and `chooseTarget`; identical to the branch's `scripts/space-displays.ts` (`git diff --no-index` prints nothing).
- `src/platform/darwin/space-target.ts` exports `pickTarget`, `visibleSpaces`, `knownSpaces`; identical to the branch's `scripts/space-target.ts`.
- `src/platform/darwin/space-guard.ts` exports `guardOnScreen` and `guardHidden`; identical to the branch's `scripts/space-guard.ts`.

The probe launchers are on main as `scripts/probe-space-pages.ts`, `scripts/probe-space-render.ts` and `scripts/probe-space-settle.ts`. `probe-space-render.ts` differs from the branch by two lines only, and main is the newer copy: its imports point at `@/platform/darwin/space-displays.ts` and `@/platform/darwin/space-guard.ts` where the branch still imports `./space-displays.ts`.

The native SkyLight layer is on main as `src/cli/perf/sls-native.c`, `src/cli/perf/sls-native.ts` (`slsNative()`, `SlsNative`) and `src/cli/perf/sls-window.c`, all three identical to the branch.

The branch's two tests are on main as `src/platform/darwin/space-guard.test.ts` and `src/platform/darwin/space-target.test.ts`, and `scripts/space-probe.test.ts` imports them through the platform paths, so the assertions that refuse an on-screen window by name and refuse a Space a display is showing run today.

On the question asked directly: the branch's scripts are not the same work as `src/platform/darwin/space-no-switch.test.ts` or the documented `testing.space`. They are the probe half, and they are on main under the names above. `space-no-switch.test.ts` is a separate, later assertion nothing in the branch has: it greps the source of every module a launch of this feature runs through for the exact symbol `SLSManagedDisplaySetCurrentSpace` and fails if a later edit adds the call that would take the human's screen. `testing.space` (`src/config/types-testing.ts`, `TestingSpace`) is the shipped config the probe consumes. Main holds all three layers, the branch holds one.

## `unused/backup/h22-shim-pre-rebase`

Verdict: superseded.

Main dropped the numeric prefixes and kept the units, symbol for symbol:

- `106_accessibility_focus.c` is `src/platform/darwin/shim/accessibility_focus.c`, function `crust_ax_focus`, called through `src/platform/darwin/accessibility-page-ffi.ts` and `src/platform/darwin/accessibility.ts`.
- `98_menu_prelude.c` is `src/platform/darwin/shim/menu_prelude.c`, holding `menu_responds`, `menu_has`, `menu_nsstring`, `menu_app` and the rest of the prelude, with `98_menu_api.c` as `menu_api.c` (`menu_api_begin`, `menu_api_install`, `menu_api_item`, `menu_api_submenu`) and `98_menu_read.c` as `menu_read.c` (`menu_api_read`, `menu_api_read_title`, `menu_api_read_enabled`).
- `121_content_world.c` is `content_world.c`; `115_window_material.c` is `window_material.c`; `108_find.c` is `find.c`, which keeps `crust_find_search`, `crust_find_repeat`, `crust_find_set_sink`, `crust_find_available`.
- The private source directory is `src/native-source.ts`, not `src/private-source.ts`. The branch's single export `privateSourcePath(name, source)` is main's `nativeSourcePath(name, source, dir = nativeSourceDir())`, and main adds `sourceOwner()`, `assertPrivateSource(path, info, uid)` and `materialiseNativeSource(...)`, so the per-user materialisation landed and grew an ownership assertion the branch does not have.

Every test the branch adds exists on main under the same name: `src/platform/darwin/content-world-ownership.test.ts`, `find-ownership.test.ts`, `hunt22-ownership.test.ts`, `menu-read-depth.test.ts`, `status-bar-ownership.test.ts`, `src/plugins/accessibility-trust-refusal.test.ts`, `src/plugins/testing-eval-ownership.test.ts`. `src/platform/darwin/hunt22-ownership.test.ts` is the read-only defect proof the branch was built around, and it calls `crust_ax_focus` from C today.

## `unused/backup/h22-shim-pre-rebase2`

Verdict: superseded.

The same unit set as the branch above, plus the `testing-eval` ownership work and the `accessibility.ts` changes, all present on main:

- `src/plugins/testing-eval.c` carries `te_release`, the one-release-per-object balance the branch adds, and its header records the rule the branch proves: each evaluation owns its own block so a late answer cannot inherit a newer command's id.
- `src/platform/darwin/accessibility.ts` and `src/platform/darwin/accessibility-page-ffi.ts` hold `crust_ax_focus` wiring and `ACCESSIBILITY_PAGE_SYMBOL_NAMES`.
- `src/platform/darwin/shim-audit.test.ts` exists, which is where the branch's "route ownership proofs through the audit wrappers" commit landed.

The `examples/dogear/src/selfcheck/steps.tsx` native-rebuild step is on main too: the same self-check block runs eight native rebuilds and reports `${native.length} native rebuilds answered`, guarded by `native.length === 8 && native.every(Boolean)`. The branch's file appears in the `main...branch` stat only because the diff base is the merge base, not main's tip, so a hunk in that stat never implies main lacks the line.

## `unused/fix/h22-shim`

Verdict: superseded.

This is the rebased form of `pre-rebase2`: same file list, same symbols, and the numbers match that branch's `main...branch` stat one for one. Nothing here is absent from main that is not also absent from `pre-rebase2` above, and every unit it touches is a numbered file main now ships unprefixed (`accessibility_focus.c`, `menu_prelude.c`, `content_world.c`, `window_material.c`, `find.c`, `prelude.c`).

One difference worth stating: the branch splits each block callback into four fixed slots (`find_invoke_0` through `find_invoke_3` with `find_invokes[FIND_SLOTS]`). Main's `find_ids.c` replaced that with a single `find_invoke` plus `crust_find_block_release`, `crust_find_blocks_drain` and `crust_find_blocks_pending`, and `snapshot_ids.c` did the same for captures, so main's version is later and releases blocks the branch's slot table only overwrites.

## `unused/fix/darwin`

Verdict: superseded.

All three named units are on main at their consolidated names:

- `109_find_ids.c` is `src/platform/darwin/shim/find_ids.c`, with `find_block_init`, `find_block_for`, `crust_find_block_ready`, and the release and drain calls noted above.
- `110_navigation_policy.c` is `src/platform/darwin/shim/navigation_policy.c`, with `nav_policy_sink`, `nav_decide_policy`, `crust_nav_set_decision_sink` and `crust_nav_decision_url` identical to the branch.
- `125_snapshot_ids.c` is `src/platform/darwin/shim/snapshot_ids.c`, with `shot_block_init`, `shot_block_for`, `crust_shot_blocks_drain` and `crust_shot_blocks_pending`.

The branch's second commit, "gate every browser navigation through `onNavigate`", is `src/platform/darwin/browser-navigation-policy.ts` on main, carrying the same module comment about one process-wide JSCallback looked up by webview pointer, and it is called from `src/platform/darwin/browser-build.ts` line 55 as `decideFor(web, input.onNavigate)`. `src/platform/darwin/browser-navigation.test.ts` asserts that contract; it is 20 tests green in the batch above.

`src/platform/darwin/preview.ts`, `snapshot.ts`, `snapshot-read.ts`, `snapshot-unit.ts`, `webview-configuration.ts` and `runtime-network.ts` all exist on main, and `snapshot-unit.test.ts` is 12 tests green, so the snapshot id plumbing this branch introduces is already exercised.

## `unused/lane/darwin-browser`

Verdict: superseded.

- `src/platform/darwin/browser-errors.ts` `asFailure` and `absent` are `src/plugins/browser-failures.ts` `asFailure` and `absent(label, command?)` on main, which adds a `guarded` wrapper around the same two shapes. `asFailure` still maps a `CrustError` with code `bad-request` through unchanged and everything else to `handler-error`.
- `131_browser.c` is `src/platform/darwin/shim/browser.c`, with `shim_browser_view_new`, `shim_browser_view_set_frame`, `shim_browser_view_set_autoresize`, `shim_browser_view_set_hidden`, `shim_browser_attach`, `shim_browser_detach`.
- `132_browser_ui.c` is `src/platform/darwin/shim/browser_ui.c`, with `shim_browser_ui_install`, `shim_browser_ui_installed`, `shim_browser_ui_uninstall`, `shim_browser_set_sink`, and `br_record_popup` for the `target=_blank` handoff.

The TS surface is on main and wider than the branch: `browser.ts`, `browser-platform.ts`, `browser-ports.ts`, `browser-surface.ts`, `browser-unit.ts`, `browser-build.ts`, `browser-capture.ts`, `browser-surfaces.ts`, `browser-navigation-policy.ts`, plus the plugin half `browser-args.ts`, `browser-origin.ts`, `browser-popup.ts`, `browser-failures.ts`, `browser-fake.ts`. Tests present: `browser-adapter.test.ts`, `browser-unit.test.ts`, `browser-capture-parity.test.ts`, `browser-navigation.test.ts`, `browser-origin.test.ts`, `browser-popup.test.ts`, and the ownership pairs.

## `docs/boot-marks-review`

Verdict: superseded.

`docs/reviews/perf/27-boot-marks-review.md` is on main and identical to the branch's copy (`git diff --no-index` prints nothing), so the document itself landed.

The code it reviews also landed, and moved further than the branch: the marks now live in `src/boot-marks-lazy.ts`, which exports `bootMarksEnabled`, `bootMark`, `bootMarks`, `bootCpuMarks`, `clearBootMarks`, `mountJoinDeferred` and `joinMount`, while `src/boot-marks.ts` is reduced to `bootCpuStamp()` so a gate-off launch never evaluates the rusage reader. That is exactly finding 1 of the review document, applied: the static import the document calls out is gone.

The branch's `src/boot-marks.test.ts` has no file of that name on main, and it does not need one: its cases were carried into `src/boot-marks-lazy.test.ts`, which holds "off by default and off with either flag alone", "on only with both flags exactly 1", "records nothing while the gate is off", "records a wall stamp while the gate is on, and copies cannot mutate the record", plus later cases for the cached gate answer, the defer experiment and `joinMount`. `src/cli/perf/cpu-rusage.ts`, `scripts/perf/startup-boot-split.ts`, `startup-boot-split.test.ts` and `startup-boot-split-labels.ts` are all present.

## Nothing was applied

No branch reached the "main lacks it" condition, so no scratch tree took a patch and no gate ran against branch code. Every check above ran against `origin/main` itself in the `verify/c` worktree, which is the useful direction: it shows the behaviour is live today rather than only present in a diff.
