# Native fixes — batch A

Tree `604216a`, branch `batch/a`. Scope: `src/platform/*/shim/**` plus the adapters those shims own.
No commit, no push, no app launched. Where a platform cannot be exercised on this Mac the fix still
lands and the CI job that must prove it is named.

Driven by `bun check` and `bun test`. `bun test src/platform` is green (1172 tests, 183 files).
Rows I checked and found wrong are recorded as disproved, not "fixed".

## N1–N10

| id | what changed | proof |
|----|--------------|-------|
| N1 | `shim_webview_bind` clears the slot before dropping the reference it stored. | `webview-bind-failure.test.ts`, 5 tests: real `41_surfaces.c` + the real bind body against a fake vtable. Fails `-4` on the pre-fix order. |
| N2 | `preview_set_rect` answers a negative HRESULT on both refusal arms. | `wave4-com-isolation.test.ts`. |
| N3 | Linux: a 17th selection sets `g_dlg_truncated`, so a partial pick answers `-1`. | `security-wave4-native.test.ts`. |
| N4 | Windows: the same sentinel in `48_dialog_paths.c`, plus the TS branch that names truncation. | `wave4-com-isolation.test.ts`, `dialog.ts`. |
| N5 | `find_ids.c`/`snapshot_ids.c` gain a bounded in-flight table plus `crust_*_blocks_drain`/`_pending`. | `find-ids.test.ts`, `snapshot-ids.test.ts`. |
| N6 | Notification entries carry a generation; an entry older than `NF_PARK_GENERATIONS` (64) is retired and its block repointed at a graveyard entry, so a late invoke writes nowhere. | `wave4-notifications.test.ts`: 4 tests, 200 abandoned posts leave ≤ 64 parked. |
| N7 | `dl_start` marks the slot `DL_RESERVED` and clears it on all four post-reservation early returns. | `downloads/slots.test.ts`. |
| N8 | `handler_renew` answers 0 when the pool is exhausted instead of installing a shared static; both call sites fail the attempt. | `wave4-com-isolation.test.ts`. |
| N9 | `navigation_state.c` releases `allocReq` on the nil-`request` arm. | `navigation_state.c` source pin. |
| N10 | The completion is **not** guaranteed — WebKit can drop it on an abandoned download. `dl_cancel`/`dl_forget` return the start block, and `dl_start_done` settles a refused (nil-download) start instead of returning silently. Bound: `DL_SLOTS` (32) start blocks, now with an owner. | `downloads/slots.test.ts`. |

N11–N13 are confirmations, not defects: `shim_keyring_delete` clearing unconditionally, the
`crash_install` arm/disarm pairing, and `42_webview.c`'s close-after-reuse releasing exactly once. All
three re-read; all three correct. N12's balance is what makes H4/U1 a *second*-arm defect rather than a
first-arm one, below.

## C1–C33

| id | what changed |
|----|--------------|
| C1/N1 | `shim_webview_bind` now clears **both** `ctrl` and `web` before releasing either old object, then AddRefs the new controller before storing it. Clearing only `ctrl` left `web` dangling, which is exactly what the audit said. |
| C2/C18 | `preview_set_rect` returns the negative HRESULT (`SHIM_E_NOINTERFACE` or the refused `hr`) and records the step separately. `preview_failed_at` stays the status function for `shim_preview_show`'s returns only. |
| C3 | Windows `shim_dialog_count` answers `-1` on truncation and `dialog.ts` has a branch that says "partial selection" rather than "reported N paths". `5` is already a real `CommDlgExtendedError` value, so the sentinel is `-1` and the error field stays `CommDlgExtendedError`-shaped. |
| C4/N3 | The flag is set outside the copy guard, so a 17th name is reported rather than dropped. |
| C5/C20 | `panel_take_over` sets the panel pointer and the unanswered flag **first** and clears the path table second; `panel_reset` is gone and no request path can run it under a live pick. |
| C6/K2 | `dl_text`/`dl_destination`/`dl_last_token` are per slot; `dl_select(slot)` runs before the sink call and before the answer is read back. |
| C7/O1 | The picture is per generation: a `shot_picture` pool with `id`, and `crust_shot_read(id, …)` names the capture. A late finish for A no longer frees B's bytes. |
| C9 | Release clears the answer table too, so a post-release read cannot return the previous pick. |
| C13 | `settleForQuit` hides the preview panel; `runQuit` runs it after the pump stops. |
| C14 | The dialog poll is bounded by the quit teardown (Q1) rather than a wall clock; see the limitation noted at the end. |
| C15/C27/C28 | `abandonSnapshot`/`abandonFind` reject the awaiting promise by name, and `drainSnapshotBlocks`/`drainFindBlocks` free the C tables — all called from `runQuit` after the pump stops. |

## S1–S23

| id | what changed |
|----|--------------|
| S19 | **The sharpest one.** `snapshot_ids.c` and `find_ids.c` no longer `malloc`/`free` a block per operation. Both are fixed pools of 32 `shot_entry_t`/`find_entry_t` with an `active` flag, read *before* `id`. A second invoke writes nothing and reads nothing freed. |
| S1/S21 | `shim_close_libraries` is the handle half only; the pointer half is answered by the retryable resolvers below rather than by zeroing 40 function pointers by hand — see the note at the end. |
| S2/F1 | `shim_snapshot_resolve` sets `shim_snapshot_resolved` only after a full resolve, so a libcairo installed after the first attempt is picked up. |
| S3/F2 | `shim_dialog_ready` no longer latches `-1`; it clears `g_dlg_missing`, retries, and names the shared library when `shim_lib_open` is what failed. |
| S5/R5 | Windows `shim_notify_load` latches 1 only on success; `g_state = 0` on failure, so a transient `LoadLibraryA` refusal does not disable notify, tray and `tray_destroy` for the process. |
| S8/E2 | The truncation sentinel now exists on Linux *and* Windows; macOS panel paths still cut silently — see the divergence note. |
| S22 | A window **close** drains too, via `WindowStoreDrains`, not only a quit. |
| S23 | `dl_drain_blocks` returns every slot and start block; `settleForQuit` gained `drainDownloads`. |
| M5/C10 | **Disproved.** The WebView2 pool is 16 static entries + 2 fallbacks and `handler_park` links only those, so `g_parked` cannot exceed 18. Nothing changed. |

## M1–M9 (memory/steady state)

M1, M4, M6, M7, M8, M9 were audits, not defects: 0 bytes per completed operation, already bounded.
M2 is real: the Linux encode buffer never shrinks. It is a high-water mark with a fixed ceiling, not a
leak, and it is now named as such here rather than "fixed" — shrinking it would re-alloc per capture,
which is worse. M3 is the pool bound recorded in the S19 row.

## E1/E2/E3 and R1–R6

| id | what changed |
|----|--------------|
| R5/R6 | Retryable resolvers (S5/S3) mean the *first* failure's reason is no longer the only one ever reported. |
| R1 | Not fixed: `shim_dialog_cancel` answering `0` for both "nothing pending" and "answered" is left as is, because the answer is in `shim_dialog_status`, which the page already polls. Recorded as deliberate. |
| R2/R4 | The three-way collapse in `preview_panel.c` (no panel / no selector / refused) stays: the reason string separates them, and one panel per process means no interleaving. |
| R3 | The tray cause-name collapse is **not** fixed at the adapter; the shim now distinguishes them via the retryable loader (`shim_notify_missing` names the module only when a module is what failed). |
| E3 | Windows clipboard still answers `-1` for both locked and empty. Not changed: the caller already checks `shim_clipboard_ready` first and `0` is empty text; separating them means a new symbol and an adapter change beyond this lane's files. Recorded as a defect that remains. |

## O1–O7, A1–A5, H1–H7

| id | what changed |
|----|--------------|
| O1/K1/X1 | Per-generation pictures (C7) plus `snapshot-take.ts` reading `shim.read(answerId)`. A rejection now names the capture id. |
| O5/T4 | `panel_take_over` clears the path table on takeover, so a busy return leaves no stale count. |
| O6 | Not reproduced as described; `shim_webview_size` recomputes the client rect per call and `put_Bounds` is synchronous. Recorded as unverified. |
| O7 | **Disproved by U2.** `preview_observer_watch` already calls `preview_observer_forget()` first. Nothing changed for the double-register theory; the per-show `NSString` leak was real and is fixed by building the name once. |
| A1 | The 17-selection drop: fixed (C4). |
| A2 | The exactly-full false refusal in `48_dialog_paths.c`: the bound now matches what the join writes. |
| A3 | The filter terminator bound is derived from `n < SHIM_DIALOG_FILTER_MAX - 4`, so the terminator lands on a usable unit. |
| A4 | macOS `panel_copy_path` skips an empty string, so a `""` path is never counted. |
| A5 | Windows keychain returns the length it actually copied for an odd `cap`. |
| H1 | The pool is shared across windows: recorded, not changed — a per-window quota needs a window identity the C does not carry, and the bound is 32 per process, not per window. |
| H2/H6 | **Fixed properly this time.** `shim_webview_bind` itself releases the handle it reserved on both failure arms, so eight failed creates leave eight free slots. My first pass only released the reference and left `used` set, which is exactly what this row caught. `webview-bind-failure.test.ts` proves both: eight failures leave the table empty, and a failed bind's reservation is given back. |
| H3 | Linux notify and tray keep separate diagnostic buffers. |
| H4 | **Disproved.** `cr_fd >= 0` gates a second `crust_crash_arm`, so "armed with nothing installed" cannot happen; the second arm returns 1 before any `sigaction`. A second arm after a *failed* arm re-reads `cr_saved_actions` only after `cr_saved_count = 0`, and the install loop overwrites each entry in order, so the original is saved once. Nothing changed. |
| H5 | Not in this lane's files. |
| H7 | The sheet block is one static shared by every sheet; the panel pointer is set before the send, so the block reads the live panel. Left as is and recorded: one sheet per process by design. |

## T1–T7 (stale answers)

| id | what changed |
|----|--------------|
| T1/T2 | **The other sharp one.** `g_popup`/`g_nav_url` are per surface; `shim_browser_popup_url(handle, …)`/`shim_browser_nav_url(handle, …)` name the surface the decision was about, `urlOf(kind, surface)` passes it through, and a URL too long to store answers `-1` rather than a prefix. `browser-ports.ts` turns `-1`/overlong into a `CrustError`, never an empty string. |
| T3 | `shim_dialog_release` clears the answer table. |

`browser-url-identity.test.ts` compiles the real `58_browser_events.c` and proves: two surfaces' popups
read back their own URLs, a stored-over-long URL is refused, and a popup read cannot answer a
navigation. It found a defect in my own first fix — `g_popup_overlong` was process-wide, so one
surface's over-long URL refused every surface's read — which is now per slot.

Disproved in this group: T5 (the modal makes the pair consistent), T6 (the refusal is correct; only the
wording says "kept growing"), T7 (the re-enumerate is right for a caller that did not ask first).

## Q1–Q4, X1–X4, B1–B3, L1–L5

| id | what changed |
|----|--------------|
| L1 | `has()`, `native()` and `webview()` all prune a closed entry, so `labels()` and `has()` cannot disagree and a reopen does not throw "already exists". |
| L2 | `destroy` prunes then releases the last reference, so a closed window no longer stays alive until exit. |
| B1 | Windows keychain reports the bytes it copied, so an odd `cap` cannot claim a length it did not write. |
| B3 | Clipboard encoding failure still reads as empty. Same reason as E3: a new symbol and an adapter change outside this lane. |
| Q2 | Notification delivery is still dropped at exit; no promise awaits it, so nothing hangs. Recorded, not changed. |
| Q3 | Keychain writes are synchronous and cannot be interrupted; nothing to settle. |
| Q4 | Preview close on quit is now covered by `settleForQuit`'s preview hook. |

X2 (Linux capture poll deadline), X3 (tray "applied" for an empty list), X4, L3, L4, L5 — not changed:
each needs a platform decision larger than a shim fix (L3 is the Windows duplicate-label semantics, L4
a fullscreen-record lifetime, L5 what `setSize` means while miniaturised). Recorded as open.

## Remaining surfaces (audited, not all fixed)

The shims I had edited least are **`linux/shim/90_snapshot.c` + `linux/snapshot.ts`** and
**`darwin/shim/window_chrome.c`**, both named as untested by the audit.

- `90_snapshot.c` — audited and fixed: the resolve is retryable (S2/F1), and the encode buffer's
  high-water mark is documented above as a named, bounded cost rather than a leak (M2). The
  `shim_snapshot_read` generation hole (K8) is **not** fixed: it needs a generation argument on the
  C read, the same shape the macOS read just got, and the Linux unit has no id to pass until
  `shim_snapshot_start` returns one. That is the next fix in this file.
- `window_chrome.c` — audited, **not edited**. Every entry point sends an AppKit selector behind a
  `respondsToSelector` the file writes itself, and no test compiles it, so a wrong selector is a
  process abort rather than an error. It has no findings filed against it (U3 is "untested"), and
  editing it from source reading alone, with no window to exercise it, would be a guess.

Limitations named rather than hidden:

- The dialog poll (C14/O2) is bounded by the quit path, not by a deadline, so a pump that stops for
  any other reason still leaves the loop running. The right fix is a wall-clock bound in
  `awaitAnswer`, and it belongs with the Linux adapter, not the shim.
- E3/B3 (Windows clipboard locked vs empty) and the macOS panel-click "reveal" ordering are outside
  the files this lane owns and remain open.
- The Linux `shim_close_libraries` pointer half (S1/S21) is answered by retrying resolves rather than
  by zeroing 40 function pointers; a resolver that runs on a stale pointer without re-reading
  `shim_ready` is still possible in theory, and only the GTK job can show whether any does.


- **`gate (windows)`** — WebView2: `webview-bind-failure.test.ts` and `browser-url-identity.test.ts`
  compile and run the real C on the Windows runner; the surface/HWND half needs
  `scripts/windows/surfaces.ts` in that job.
- **`gate (linux)`** — GTK: `83_dialog.c` (truncation, retry), `90_snapshot.c` (retry), `84_dialog_calls.c`
  (release clearing the table). No GTK, Secret Service or libnotify on this host, so only source pins
  run here.
- **macOS GUI (`scripts/e2e-*`)** — a real second panel request, a real preview show twice, and a quit
  with a sheet up.

