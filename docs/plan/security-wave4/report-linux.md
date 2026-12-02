# Report — Linux native (wave 4)

Tree: `/Users/jyz/dev/worktrees/crust/merge-main`, base `eef278f`. No commit, push, tag, PR, GUI or e2e.

## 1. Concurrent dialogs — fixed by serialising, with a bounded wait

**Decision.** Serialise in the adapter, not a bare second-request refusal. The native slot is one global
dialog; a queued pick waits for the panel ahead of it, so two `Promise.all` picks from one page both get
their own answer. The wait is bounded at `DIALOG_QUEUE_TIMEOUT_MS = 120_000`: a panel nobody answers
cannot hold a queued pick forever, and the queued pick refuses with
`crust: savePanel timed out waiting for the open panel; cancel it first`. A two-minute bound is longer
than a normal file pick and shorter than a permanent hang; a bare refusal would make a common pattern
(`Promise.all`) fail for no reason.

**Changed.** New `src/platform/linux/dialog-slot.ts` owns one synchronous-first claim queue: the first
pick reaches the native start in the same turn (so the existing cancel race still works), a queued pick
awaits its turn, and a timed-out waiter removes itself without wedging the slot. `dialog.ts` claims
before `shim_dialog_open`/`shim_dialog_save` and releases in `finally`. The `return await awaitAnswer(…)`
is load-bearing: a bare `return` runs `finally` immediately and releases the slot while the panel is
still up.

**Test.** `src/platform/linux/dialog-slot.test.ts` — two overlapping picks from one adapter assert the
second native start has not happened synchronously, then each gets its own paths (`/first`, `/second`);
a cancel case asserts the queued pick starts after the cancelled one; a direct slot case asserts the
named timeout and that a later claim is still immediate. All four fail against the old adapter.

**Deliberately unchanged.** No native "busy" status and no request ID in C — the queue makes concurrent
starts unreachable through the one adapter registered per Linux run. Native requests made outside the
adapter would still replace the slot; none exist in crust.

## 2. Keyring 64 KiB — fixed in both directions

**Changed** (`70_keyring.c`). `shim_keyring_set()` now counts the secret and refuses
`length >= SHIM_KEYRING_MAX` with `shim_error` text naming the 64 KiB buffer, so a credential the read
path reports as `-2` can never be created. The read path's own boundary (`i < SHIM_KEYRING_MAX - 1`
plus the non-NUL cut-point check) is unchanged: 65535 bytes still return, 65536 are refused.
`shim_keyring_delete()` no longer probes with the bounded `shim_keyring_get()`; it calls
`secret_password_clearv_sync` directly, so an oversized entry written by an older release can be
removed. "Not found" still maps to `0` from the clear result.

**Test.** `src/platform/linux/security-wave4-native.test.ts` asserts the write guard, the read cut-point
pair, and that delete calls `shim_secret_clear` without calling `shim_keyring_get`. These fail against
the old source. No libsecret provider exists here; a real provider must prove the 65535/65536 boundary
and deletion of an already-stored oversized value.

**Deliberately unchanged.** `keychain.ts` still maps a too-long *read* to a refusal; the new write
refusal reaches it through the existing native error text, so no TS edit was needed.

## 3. notify/tray failed load — fixed

**Changed** (`80_notify.c`, `81_tray.c`). State is no longer set to `-1` before `dlopen`. Every symbol
is resolved into `ok` first; any missing symbol routes through `shim_notify_fail()` / `shim_tray_fail()`,
which `dlclose()` the handle, clear it, zero every function pointer (no pointer into a closed library
survives), set state `0`, and return `0`. A later call retries from scratch. `shim_sym` now records only
the first missing name during an attempt, so the named refusal still points at the real gap. `dlclose`
is declared in the notify unit, which precedes tray in the shared compilation unit.

**Test.** `security-wave4-native.test.ts` asserts the single cleanup branch, `dlclose` plus handle/pointer
clearing, state `0`, no `-1` latch, and the first-gap name rule. `notify-tray-source.test.ts` previously
pinned exactly two libc imports; it now names the three the unit calls (`dlopen`, `dlsym`, `dlclose`) —
that test encoded the old behaviour and had to change because failure cleanup needs `dlclose`.

**Deliberately unchanged.** Successful loads are untouched: state `1` is still set only after every
symbol resolves.

## 4. Multi-file selection leak — fixed

**Changed** (`83_dialog.c`). `shim_dlg_collect()` walks the whole `GSList`; only the first 16 names are
copied, but every name goes through `shim_dlg_free` (the GLib `g_free` resolved by the unit) before
`g_slist_free` drops the nodes. The 16-path answer cap is unchanged.

**Test.** `security-wave4-native.test.ts` asserts the loop no longer stops at the cap, that the copy is
guarded by `g_dlg_count < SHIM_DIALOG_MAX`, and that the free sits after (outside) that guard.

## Files touched

Owned list: `dialog.ts`, `shim/84_dialog_calls.c` (no edit needed), `shim/83_dialog.c`,
`shim/70_keyring.c`, `shim/80_notify.c`, `shim/81_tray.c`. Added, all under this cluster:
`dialog-slot.ts`, `dialog-slot.test.ts`, `security-wave4-native.test.ts`. Edited one existing cluster
test, `notify-tray-source.test.ts`, for the third libc import as described. No other lane's file edited.

Both C units pass `clang -fsyntax-only -x c -Wall` here (no GTK/secret-service linkage). Only a GTK
machine can prove: the >16-selection free with a counting `g_free`, an incomplete `libnotify.so.4` /
`libgtk-3.so.0` retry without a leaked mapping, and the real libsecret store/get/delete boundary.

## Behaviour changes (for the changelog)

- Two overlapping Linux picks now queue (second waits up to 120 s) instead of the second replacing the
  first panel; a queued pick that times out throws a named error.
- A Linux `keychain:set` with a secret of 65536 bytes or more is now refused instead of stored
  unreadably; `keychain:delete` can now remove an oversized entry from an older release.
- A missing libnotify/GTK symbol no longer latches a permanent refusal; the next command retries.
- Selecting more than 16 files no longer leaks one GLib string per extra file.

## Not fixed, needs a decision

- None.

## Gates

- `bun check …` → `✓ No type errors in 411 files [113.65ms]`
- `bun test …` → `Ran 64 tests across 7 files. [720.00ms]` (64 pass, 0 fail)
- `bun run check:lines` → `check:lines  PASS  no file exceeds 200 lines under src, scripts, examples, site, templates`
  (an intermediate run was red on other lanes' `src/platform/linux/browser.ts` and
  `src/platform/windows/browser.test.ts`; those were fixed by their owners).

## Continuation 4 — three more Linux dialog findings

### 5. Busy guard — added natively as well as in TS

The earlier `dialog-slot.ts` queue already makes a second start unreachable **through the adapter**,
so one page's two picks cannot replace each other. That is not enough for the shim's own contract:
`shim_dlg_start()` still called `shim_dialog_release()` unconditionally, so any caller outside the
adapter could destroy a live chooser and reset the shared status/paths. Added the same guard macOS has:
`if (g_dlg_state == SHIM_DIALOG_PENDING || g_dlg_dialog) return -4;` **before** any release or reset.
`-4` is mapped in `dialog.ts` to `crust: <command> is already pending; cancel it first`. Answer-bearing
releases are unaffected because they run from state `accepted`/`cancelled`, after `awaitAnswer` has read
the result. Keeping the guard in C as well as TS means the invariant cannot be broken by a future caller
that bypasses TypeScript.

### 6. Truncation — refused, never returned

`shim_dlg_copy()` now returns 1 when the source did not fit the 1024-byte buffer (non-NUL at the cut
point). `shim_dlg_collect()` sets `g_dlg_truncated`, and `shim_dialog_count()` reports `-1` instead of a
count. No new FFI symbol: `dialog-answer.ts` maps the sentinel to
`crust: <command> selected a path longer than the 1023-byte shim buffer`, and `awaitAnswer` releases the
panel in a `finally` even on that refusal, so a retry is possible. A 1023-byte path still works; a
1024-byte path is refused rather than silently becoming a different file.

### 7. `g_object_unref` — both answer paths

`gtk_file_chooser_native_new()` returns a referenced GObject. `shim_dialog_release()` now calls
`shim_dlg_destroy()` and then the already-resolved `shim_dlg_object_unref()` before clearing
`g_dlg_dialog`. Accepted and cancelled answers both reach this path, and the pointer is cleared, so a
second release cannot double-unref. The busy guard refuses before releasing, so it cannot unref a dialog
still in use.

### Tests and files

- `dialog-slot.test.ts`: native `-4` start is a named error; a truncated answer (`count -1`) rejects
  with the 1023-byte message and still calls release. Both fail against the old adapter.
- `security-wave4-native.test.ts`: source guards for the busy-before-release order, destroy-then-unref
  before pointer clear, the copy return flag, the truncation sentinel, and the earlier fixes.
- New `dialog-status.ts` and `dialog-answer.ts` hold the constants and the checked answer read;
  `dialog.ts` re-exports the original three names, so `index.ts` and existing tests keep importing from
  `dialog.ts`. Both C units still pass `clang -fsyntax-only -x c -Wall`.
- Only a GTK machine can prove: a real selection with a >1023-byte path is refused, repeated picks do
  not grow the GObject count, and a direct native second start returns `-4` without touching the live
  chooser. No app was launched.

### Additional behaviour changes (changelog)

- A native second start while a panel is up is refused with a named error; adapter callers still queue.
- A selected path longer than 1023 bytes is refused instead of returned truncated.
- Each released chooser is now unreferenced, so repeated picks no longer leak one GObject each.

### Gates (final)

- `bun check …` → `✓ No type errors in 411 files [113.65ms]`
- `bun test …` → `Ran 64 tests across 7 files. [720.00ms]` (64 pass, 0 fail)
- `bun run check:lines` → `check:lines  PASS  no file exceeds 200 lines under src, scripts, examples, site, templates`

### Not fixed, needs a decision

- None.
