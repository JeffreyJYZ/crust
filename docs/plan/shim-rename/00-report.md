# Shim rename report

## Order mechanism (found before any rename)

The concatenated window-shim unit is ordered by an **explicit ordered list of text imports**, not by a filename sort and not by a manifest. Deciding line — `src/platform/darwin/shim-source.ts:44`:

```ts
export const shimSource = SHIM_PARTS.join("\n");
```

`SHIM_PARTS` (lines 5–19, 22–38) is a literal sequence of `import … from "./shim/<part>.c" with { type: "text" }` statements. `scripts/build-native.ts:53` passes that string through `auditSource(darwinSource)` and `:90` writes the result to `dist/native/.build/<target>.c`. Every other split unit (`deep-link-unit.ts`, `navigation-unit.ts`, `menu-ffi.ts`, `find-unit.ts`, `snapshot-unit.ts`, `preview-unit.ts`, `browser-unit.ts`, `power-ffi.ts`, `network-ffi.ts`, `keychain-ffi.ts`, `accessibility-page-ffi.ts`, `downloads-ffi.ts`, `status-bar-ffi.ts`, `notifications-ffi.ts`) likewise imports its parts in an explicit order. `src/platform/darwin/arity.test.ts:93` path-sorts every `.c` file, but only to build a `name → arity` map (`:70`); that map is order-independent, so the loss of numeric prefixes cannot change its verdict.

Consequence: no manifest is needed. The numeric prefixes were documentation of the explicit list, never the mechanism. All import positions and all `join(...)` expressions were preserved verbatim; only the file names changed. The stale "Parts are numbered" paragraph in `shim-source.ts` was replaced with the real rule.

## Rename

68 files renamed with `git mv` — 64 directly under `src/platform/darwin/shim/` plus 4 under `shim/downloads/`. (The brief's "65" is three short; the on-disk count from `fd . src/platform/darwin/shim -e c | wc -l` is 68.) History follows the moves; `git status` reports all 68 as `R`.

| old | new |
| --- | --- |
| `00_audit.c` | `audit.c` |
| `10_prelude.c` | `prelude.c` |
| `20_sends.c` | `sends.c` |
| `30_webview.c` | `webview.c` |
| `40_window.c` | `window.c` |
| `50_app.c` | `app.c` |
| `55_menu.c` | `menu.c` |
| `60_panels.c` | `panels.c` |
| `70_sheet_block.c` | `sheet_block.c` |
| `75_open_panel.c` | `open_panel.c` |
| `80_save_panel.c` | `save_panel.c` |
| `85_sheet_result.c` | `sheet_result.c` |
| `90_clipboard.c` | `clipboard.c` |
| `91_opener.c` | `opener.c` |
| `92_window_state.c` | `window_state.c` |
| `93_shortcuts.c` | `shortcuts.c` |
| `94_single.c` | `single.c` |
| `95_deeplink.c` | `deeplink.c` |
| `96_os_info.c` | `os_info.c` |
| `97_screen.c` | `screen.c` |
| `98_menu_api.c` | `menu_api.c` |
| `98_menu_prelude.c` | `menu_prelude.c` |
| `98_menu_read.c` | `menu_read.c` |
| `99_menu_context.c` | `menu_context.c` |
| `100_window_chrome.c` | `window_chrome.c` |
| `101_clipboard_image.c` | `clipboard_image.c` |
| `102_locale.c` | `locale.c` |
| `103_theme.c` | `theme.c` |
| `104_dock.c` | `dock.c` |
| `105_power.c` | `power.c` |
| `106_accessibility.c` | `accessibility.c` |
| `106_accessibility_focus.c` | `accessibility_focus.c` |
| `106_accessibility_page.c` | `accessibility_page.c` |
| `107_navigation.c` | `navigation.c` |
| `107_navigation_install.c` | `navigation_install.c` |
| `108_find.c` | `find.c` |
| `109_find_ids.c` | `find_ids.c` |
| `109_navigation_state.c` | `navigation_state.c` |
| `110_navigation_policy.c` | `navigation_policy.c` |
| `110_network.c` | `network.c` |
| `111_crash.c` | `crash.c` |
| `112_crash_install.c` | `crash_install.c` |
| `113_network_serve.c` | `network_serve.c` |
| `114_network_probe.c` | `network_probe.c` |
| `115_window_material.c` | `window_material.c` |
| `116_power_events.c` | `power_events.c` |
| `117_lifecycle.c` | `lifecycle.c` |
| `118_keychain_a.c` | `keychain_a.c` |
| `119_keychain_b.c` | `keychain_b.c` |
| `120_network_status.c` | `network_status.c` |
| `121_content_world.c` | `content_world.c` |
| `122_media_capture.c` | `media_capture.c` |
| `123_snapshot.c` | `snapshot.c` |
| `124_snapshot_read.c` | `snapshot_read.c` |
| `125_preview.c` | `preview.c` |
| `125_snapshot_ids.c` | `snapshot_ids.c` |
| `126_preview_data.c` | `preview_data.c` |
| `126_snapshot_prime.c` | `snapshot_prime.c` |
| `127_preview_observer.c` | `preview_observer.c` |
| `127_snapshot_flat.c` | `snapshot_flat.c` |
| `128_preview_panel.c` | `preview_panel.c` |
| `129_preview_probe.c` | `preview_probe.c` |
| `131_browser.c` | `browser.c` |
| `132_browser_ui.c` | `browser_ui.c` |
| `downloads/00_prelude.c` | `downloads/prelude.c` |
| `downloads/10_block.c` | `downloads/block.c` |
| `downloads/20_delegate.c` | `downloads/delegate.c` |
| `downloads/30_api.c` | `downloads/api.c` |

References updated across `src/`, `scripts/`, `docs/` and `site/`. Four old basenames are shared with other platforms (`10_prelude.c`, `30_webview.c`, `40_window.c`, `downloads/00_prelude.c`), so bare occurrences in Linux/Windows docs were left alone; only fully qualified `src/platform/darwin/shim/…` references and darwin-only review docs were rewritten. Names inside `.c` comments were deliberately left untouched: editing them would break the byte-identity proof below.

## Units still split

All multi-part units stayed split. No manifest was added, because the ordered import lists already make order deterministic. No parts were combined:

- Every combined unit except find exceeds the 200-line cap (deeplink+lifecycle 283, accessibility trio 362, navigation quartet 438, menu quartet 414, snapshot quintet 487, preview quintet 483, browser 243, network 296, keychain 290, power 320, crash 244, downloads 366).
- find + find_ids would be 199 lines, but the split is not line-cap-only: `shim-audit.test.ts:164-165` and `find-ownership.test.ts:16` compile the two parts separately to mutate one half and prove the other is unaffected. Joining them would remove that proof.

## Concatenation diff

Before: `bun run build:native` on the unmodified tree, copied to a scratch file. After: the same command after all renames.

```text
sha256 before  dist/native/.build/bun-darwin-arm64.c  670c57dc94da22789aae4a78f73c7afa2179ee9294f73e5939e5db5ca31ed8e1
sha256 after   dist/native/.build/bun-darwin-arm64.c  670c57dc94da22789aae4a78f73c7afa2179ee9294f73e5939e5db5ca31ed8e1
cmp: identical (0 differing bytes)
```

No `#include` edits were needed — the parts carry no includes. The build also answered `symbols 87 declared, 0 missing (dlopen)` both times.

## Gates

| command | result |
| --- | --- |
| `bun check` | PASS — no type errors in 1,445 files |
| `bun run test` (includes the darwin tests) | PASS — 3,349 pass, 1 skip, 0 fail (3,350 across 553 files) |
| `bun run check:lines` | PASS — no file exceeds 200 lines |
| `bun run verify:package` | PASS — 47 checks, compiled shim, installed tarball |
| `bun run e2e:occlusion` | PASS — 42/42 assertions, no surviving processes |
| `bun fmt --check src/platform/darwin` | PASS — all 186 files formatted |

`bun run build:native` also passed twice (87 declared symbols, 0 missing) and is the source of the byte-diff above. CHANGELOG untouched. No commit, no push, no CI watch.

## Follow-ups

- `src/cli/assets.ts:83` illustrated embedded-path trimming with `darwin/shim/10_prelude.c`. The example is now `darwin/shim/<name>.c`, so a future part rename cannot stale it.
- `docs/reviews/resize/AUDIT.md:112` cited `10_prelude.c:168-178` for `shim_pump`; that range is `shim_com_init` and the `MSG` typedef. The function is at `10_prelude.c:185-195` (read directly from the Windows shim), and the citation now says so.

## Windows stays numbered

This rename applied to `src/platform/darwin/shim/` only. `src/platform/windows/shim/` keeps every numeric prefix (`10_prelude.c`, `42_webview.c`, …) and `src/platform/windows/shim-source.ts:11,131` still imports and lists those exact names. `git diff --numstat -- src/platform/windows` is empty. Do not "fix" Windows.
