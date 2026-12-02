# Verify — Linux native (continuation 3)

Read-only source review at `eef278f`. No GTK, Secret Service or libnotify on this macOS host; no app,
probe or test run. All four mechanisms are visible in current C/TS source; where a runtime precondition
is external (an incomplete Linux library, a >16-file GTK selection) it is named explicitly. None of the
four findings named a severity in `00-findings.md`; severities below are mine.

| Finding | Verdict | Severity (mine) | Decisive file:line | Reason |
| --- | --- | --- | --- | --- |
| Concurrent Linux dialogs | confirmed | medium | `84_dialog_calls.c:48` + `dialog.ts:108-123` | Second start releases/replaces the one native slot; first promise still polls the same globals and has no per-request identity. |
| Keyring oversized secret undeletable | confirmed | low | `70_keyring.c:100`, `:142-145`, `:151-153` | Write stores any length; read returns `-2`/null above 64 KiB; delete reads first and returns `-1` without clearing. |
| notify/tray failed load leaks handle | confirmed | low | `80_notify.c:113-128`, `81_tray.c:40-64` | Failure state is set before symbol resolution; every missing symbol returns without `dlclose`, and state `-1` blocks retries. |
| Multi-file selection leaks strings | confirmed | low | `83_dialog.c:125-134` | Loop stops at 16 and frees names only inside it; `g_slist_free` then frees nodes but not the remaining GLib strings. |

## 1. Concurrent Linux dialogs — confirmed (medium)

**What the code does.** Native state is one global set: `g_dlg_dialog`, `g_dlg_state`, `g_dlg_count`,
`g_dlg_paths` (`83_dialog.c:30-34`). `shim_dlg_start()` first calls `shim_dialog_release()`
(`84_dialog_calls.c:48`), which destroys the current dialog, zeroes the pointer and sets state idle
(`84_dialog_calls.c:38-42`), then clears the count (`:49`), builds a new dialog and sets `PENDING`
(`:50-58`). There is no "already pending" refusal and no request ID. The TS side has one `pending`
record overwritten by each start (`dialog.ts:108`) and one wait loop that checks only that request's
own `abandoned` flag (`:111`), then reads the global status (`:112`), global paths (`:114`, via
`readPaths` at `:79-95`) and calls global release (`:115`, `:119`). An unexpected status throws
"lost its panel" (`:122-123`). The `abandoned` flag is set only by `dialog.cancel()` (`:175-179`,
`:177`), never by a replacement start; so the comment at `:100-101` protects cancel, not a second open.

**Reachability — one page is enough; two windows are not required.** One adapter is registered for the
whole Linux run (`runtime-dialog.ts:29-38`); one bridge server (`bridge/server.ts:90-96`) with one
runner (`:87`) serves every document; `handler.ts:165-178` hands each invoke to that runner and
`invoke.ts:138` awaits the handler without a per-command lock. Each page call is an independent
`fetch` (`bridge/client/invoke.ts:106`). The limiter admits 32 in-flight
invokes per token (`concurrency.ts:17`, `:48-58`). A page holding `dialog.openPanel`/`dialog.savePanel`
(`plugins/dialog.ts:75-84`, `:92-101`) can issue both in one turn with `Promise.all`; the second start
then replaces the first dialog while the first promise is still polling. A second window works too —
separate document tokens share the same server, adapter and C statics — but is not needed. Without the
grant neither command reaches the adapter.

**Consequence.** Depending on timing the first promise reads the second dialog's accepted paths
(`dialog.ts:113-116`) or sees idle after the second release and throws (`:122-123`). The second
promise may also release a dialog the first is still reading. This is cross-request confusion inside
one app, not a capability bypass: both callers need the dialog grant.

**Smallest fix.** Give each start a monotonically increasing request ID in the shim; keep status and
paths tagged with that ID; have `awaitAnswer()` abandon the previous request and reject any answer
whose ID is not its own. At minimum, set the previous request's `abandoned` when a new start is issued.

**Test needed — yes, none exists.** `dialog.test.ts:26-34`, `:49-57`, `:105-112` exercise one pick at a
time. A test must create two overlapping promises from *one* adapter while `fakeDialogShim.status` is
pending, start the second, then set `fake.status = accepted` (`dialog-fake.ts:56-58`) and assert the
first does not return the second's `paths`; a second case must call `fake.symbols.shim_dialog_release()`
after the second start and assert the first rejects with "lost its panel" rather than silently
receiving the replacement. The fake models exactly one global status/paths pair
(`dialog-fake.ts:24-31`, `:65-68`), so it reproduces the native design.

## 2. Keyring oversized secret undeletable — confirmed (low)

**All three sides.** Write: `shim_keyring_set()` has no length check — attributes are built at
`70_keyring.c:98`, then the secret is passed straight to `secret_password_storev_sync` at `:100`; the
only bound in the file is the read buffer `SHIM_KEYRING_MAX 65536` at `:48-49`. Read: the copy loop
stops at `SHIM_KEYRING_MAX - 1` (`:135-140`), detects a non-NUL at the cut point (`:142`), frees the
source and returns status `-2` with a null pointer (`:143-145`). Delete: `shim_keyring_delete()` calls
`shim_keyring_get()` first and returns `-1` whenever that yields no pointer (`:149-153`), so `-2`
becomes a refusal before `secret_password_clearv_sync` is ever reached (`:158`). The TS adapter
matches: `set()` rejects only embedded NUL (`keychain.ts:64-74`), `get()` maps `-2` to a refusal
(`:82-83`), `remove()` maps `-1` to a thrown error (`:88-92`).

**Consequence.** A page with `keychain:set` can store a >65535-byte secret that neither `keychain:get`
nor `keychain:delete` can handle through this adapter. The value remains in the Secret Service until
removed by another tool. No disclosure beyond what the set grant already allows; impact is an
unremovable app-created entry, hence low. Precondition is a caller sending a large secret, which fits
the 2 MiB invoke body limit (`bridge/server/body.ts:12`).

**Smallest fix.** Enforce `secret.length < SHIM_KEYRING_MAX` on the write path (C and TS), and make
delete call `secret_password_clearv_sync` directly instead of probing with the bounded read; map
"not found" to `0` on the basis of the clear result.

**Test needed — yes.** `keychain.test.ts:32-48` fakes status codes and never stores a real oversized
value; `:102-105` asserts too-long read refusal, which is correct but does not cover write or delete.
A Linux CI test backed by libsecret must store a 65536-byte secret, then assert both `get` and
`delete` through the adapter.

## 3. notify/tray failed load leaks handle and is permanently refused — confirmed (low)

**What the code does.** `shim_notify_load()` sets `g_notify_state = -1` at `80_notify.c:113`, before
`dlopen` at `:115`. Each of the six symbol-resolution failures at `:120-128` returns `0` immediately;
none calls `dlclose(g_notify)`. Success is the only path that sets state `1` (`:129`), and the guard at
`:112` returns `state > 0` for `-1`, so no later call retries. `shim_tray_load()` has the same shape:
state `-1` at `81_tray.c:40`, `dlopen` at `:41`, ten bare failure returns at `:46-64`, success at
`:65`, permanent refusal at `:39`. `dlclose` is available to these units — declared in the shared
prelude at `10_prelude.c:15` and used by the keyring unit at `70_keyring.c:67` — but appears nowhere in
`80_notify.c` or `81_tray.c`.

**Consequence.** An `libnotify.so.4` or `libgtk-3.so.0` that opens but lacks one expected symbol leaks
one dlopen handle for the life of the process, and every later `shim_notify_*`/`shim_tray_*` call is
refused without another attempt even if the library is repaired or replaced. One handle, one process,
already-refused API: low. The precondition is an incomplete/older desktop library, exactly the case
these adapters claim to refuse cleanly (`80_notify.c:13`, `81_tray.c:6-7`); the C path itself is proven
from source, not inferred.

**Smallest fix.** After a successful `dlopen`, route every missing-symbol branch through one cleanup
that calls `dlclose(handle)`, clears the handle and the function pointers, then sets failure state;
consider resetting state to `0` so a later call may retry.

**Test needed — yes, on Linux.** No current test drives a missing-symbol load; `shim-source.test.ts:167-174`
checks keyring source text only. Linux CI would need a stub library that opens but omits one symbol,
then assert no leaked mapping (handle count or `/proc/self/maps`) and a second `load()` that retries.

## 4. Multi-file selection leaks GLib strings past 16 — confirmed (low)

**What the code does.** `SHIM_DIALOG_MAX` is 16 (`83_dialog.c:18`). `shim_dlg_collect()` walks the
`GSList` while `g_dlg_count < SHIM_DIALOG_MAX` (`83_dialog.c:125`); only inside that loop does it copy
a name (`:128`) and free it with `shim_dlg_free` (`:130`). When the loop exits at 16, the remaining
nodes still carry GLib-allocated strings; `g_slist_free(head)` at `:134` frees the list nodes only,
as the unit's own comment notes (`:116-117`: strings go back through `g_free`, nodes through
`g_slist_free`). The JS side caps what it believes at `DIALOG_MAX_PATHS = 16`
(`plugins/dialog-transport.ts:15`) and the adapter asks GTK only for a boolean `multiple`
(`dialog.ts:147`); neither limits how many files GTK returns.

**Consequence.** Selecting more than 16 files in one `multiple: true` panel leaks one GLib string per
extra file, per pick. Reachable only with a real GTK panel and a human/Gtk selection above 16, not
from a crafted payload; bounded by use, hence low.

**Smallest fix.** After copying the first 16, walk the remaining nodes and call `shim_dlg_free(name)`
on each before `g_slist_free(head)`; equivalently free every name in a full pass and copy only the
first 16.

**Test needed — yes.** No current test covers `shim_dlg_collect`. Linux CI needs a fake `GSList` with
more than 16 nodes and a counting `g_free` stub, asserting one free per name; the GTK panel itself is
not needed.
