# Report — macOS/Windows C and Objective-C shims

Lane owns the 13 confirmed items in `docs/reviews/security-wave4/verify-macwin.md`. One tree, no
worktree, no commit, no push, no tag, no PR, no app launch, no e2e, no GUI. Only C/ObjC shim sources
were edited; the TypeScript adapters were left to their owners.

Changed sources:

- macOS ownership: `shim/{opener,clipboard,dock,panels,open_panel,save_panel,preview,webview,navigation_state}.c`
- macOS completion identity: `notifications/{00_prelude,10_strings,30_blocks,40_modern,50_deprecated,60_exports}.c`
- macOS class disposal: `shim/browser_ui.c`
- Windows: `shim/{10_prelude,30_com,32_env,34_slots,42_webview,48_dialog_paths,54_preview,55_preview_init}.c`
- New tests: `src/platform/darwin/wave4-ownership.test.ts`,
  `src/platform/darwin/wave4-notifications.test.ts`,
  `src/platform/windows/wave4-com-isolation.test.ts`

## 1–8 — Objective-C +1 ownership leaks

Every `alloc/init` helper now has one explicit owner rule: the factory/setter that consumes the
string copies or retains it, so the caller sends `release` once, immediately after that send (or in
the one early-return branch after allocation). `crust_nav_load_url` releases `text` after
`URLWithString:` and `request` after `loadRequest:`, with the two partial-allocation exits covered.

**Tests.** `wave4-ownership.test.ts` compiles the real C files against the stub runtime and counts
`-release` sends: opener 3 (path/URL/reveal), clipboard 1, dock 1, panel file types 2, open+save
titles/name 3, QuickLook path 1, `shim_webview_load` 1, `crust_nav_load_url` 2. All 9 pass.
**Failing first:** HEAD sources driven by the same probe returned `0` opener and `0` clipboard
releases (one-off probe `wave4-head-probe.ts`).

## 9 — notification block reuse (request isolation)

`30_blocks.c` no longer has global `nf_auth_done`/`nf_auth_granted`/`nf_job_done`/`nf_job_failed` or
global error fields. Each post mints its own block and `nf_entry_t` with its own flags, error code,
domain and text; the invoke reads its entry from the block it was handed. A timed-out post parks
its entry; the late callback writes only there. `nf_reap` at the start of each post frees parked
entries whose callback already fired, never one still outstanding. `40_modern.c` reads `auth->` and
`job->` fields; `60_exports.c` calls `nf_reap`.

**Test.** `wave4-notifications.test.ts` compiles the whole notification unit against a stub ObjC
runtime, mints two blocks, grants the second and lets the first arrive late with an `UNErrorDomain`
code-1 error. It asserts distinct blocks/entries, that the stale error stays in entry 1, that
entry 2 stays granted and clean, and that reaping frees both. A source assertion checks the modern
path no longer names any old global. 2 tests pass. **Failing first:** HEAD `30_blocks.c` declares
all four global flags (`wave4-head-probe.ts`).

## 10 — notification owned objects

`nf_nsstring` results for title, body and identifier are released after their setter/factory.
`UNMutableNotificationContent` and `NSUserNotification` are released after the request factory or
`deliverNotification:`, including the title-failure and identifier-failure exits. Same rule as the
other macOS strings: one `nf_release` helper, no per-exit ad-hoc sends.

**Test.** The notification ownership probe counts four drops per post (title, body, identifier,
content); `wave4-notifications.test.ts` asserts at least four `release` sends over three posts.

## 11 — WebView2 static handler contamination (medium)

`30_com.c` uses `g_env_active`/`g_ctrl_active` pointers to one handler object per create attempt,
allocated from a bounded 16-entry pool (no new imports). `32_env.c` renews the pair at each
`shim_env_begin`/`shim_controller_begin` and parks a handler whose 5 s wait timed out. `handler_invoke`
on a detached handler takes and drops the borrowed reference, sets only its own `done`, and never
calls `shim_controller_from_callback`. Only the current environment handler may defer a controller.
Readbacks (`shim_environment_handle`, `shim_controller_handle`, `shim_env_callback`,
`shim_handler_*`) follow the current attempt; a parked attempt's late callback cannot reach them.

**Test.** `wave4-com-isolation.test.ts` compiles `30_com.c` + `34_slots.c` against a fake COM vtable
and drives two attempts plus a late callback. It asserts different handler objects, `detached` on
the abandoned one, no result replacement, only one deferred controller, one dropped borrowed ref,
and that a timeout clears the current result and stops being current. 1 test passes.
**Failing first:** HEAD declares `shim_handler g_env_handler; shim_handler g_ctrl_handler;` and has
no release helper (`wave4-head-probe.ts`).

## 12 — COM references on close (medium)

`34_slots.c` adds guarded `wv2_addref`/`wv2_release` over IUnknown slots 1 and 2. `42_webview.c`
gives each surface one owned ref to its controller and webview, releases the old pair before a slot
is reused, releases a half-bound controller when `get_CoreWebView2` fails, and releases both objects
on `shim_webview_close` after `wv2_controller_close`. `handler_init` releases a previous result when
a handler object is reused, and `handler_park` drops the reference an abandoned attempt no longer
keeps.

**Test.** The same Windows test file source-asserts the exact close/bind call sequence; the fake
vtable probe asserts the AddRef/Release counts for an abandoned callback and for the helpers.

## 13 — notification completion block + class disposal (low)

`browser_ui.c` declares `objc_disposeClassPair` and calls it immediately before both
`class_addMethod` failure returns. Without it a stubbed runtime keeps the class name reserved and a
retry cannot install the delegate.

**Test.** `wave4-ownership.test.ts` drives `br_delegate_class` with `fail_add_at` 1 and 2, asserts
one dispose per failure and a successful retry. **Failing first:** HEAD returns `-2` (no dispose).

## 14 — preview resize HRESULT

`preview_set_rect` now returns `int`, records `preview_failed_at(SHIM_PREVIEW_STEP_SET_RECT, hr)` for
a refused or absent `SetRect`, and `shim_preview_size` returns `0` on that failure instead of `1`.

**Test.** Source assertion in `wave4-com-isolation.test.ts` pins the `int` declaration, the
`>= 0` return check and the failure recording.

## 15 — dialog path truncation

`shim_dialog_utf8` returns 1 only when the whole UTF-16 path converted; a `WideCharToMultiByte`
failure now sets `g_dlg_error = 5` and writes an empty answer instead of a silently cut path.
`shim_dialog_split` marks a joined path truncated when either assembly loop hits its bound, skips
that entry and reports error 5; the folder picker refuses a path that cannot be converted.
`full[1024]` stays unchanged so the 4096-byte frame guard still holds.

**Test.** Source assertion pins the int return, the error-5 assignments, the `truncated` branch and
the absence of the old `cap - 1` truncation.

## Behaviour changes

- `crust_notification_post`: a post whose authorization/delivery wait times out still reports 1,
  but a late OS callback can no longer change a later post's status or reason. No call shape changes.
- Only if `malloc` refuses a completion block, `nf_post_modern` returns -1 with reason "the
  authorization completion block could not be allocated" / "the delivery completion block could not
  be allocated", falling through to the deprecated center as before for -1.
- Windows `shim_preview_size` now returns 0 when `SetRect` is refused or absent (previously 1);
  `shim_preview_step()`/`shim_preview_hresult()` name step 5 and the HRESULT.
- Windows dialog picks with a path longer than 1024 UTF-16 units now yield no path and
  `shim_dialog_error() == 5`, where they previously yielded a cut path. No config changes anywhere.
- WebView2: `shim_environment_handle()`/`shim_controller_handle()` return 0 for an attempt whose
  wait timed out, even if its callback arrives later; a stale callback no longer builds a
  controller for the newer window. Repeated open/close no longer accumulates controller/webview
  references.
- Changelog entries: "release owned Cocoa strings in opener, clipboard, dock, panels, preview,
  browser load and navigation"; "give each notification post its own completion entry"; "dispose a
  failed browser UI delegate class"; "isolate WebView2 completion handlers per attempt and release
  COM references on close"; "report a refused preview SetRect and reject truncated dialog paths".

## Not fixed, needs a decision

- `preview_observer.c:74` still allocates an NSString for `NSWindowWillCloseNotification` without a
  release. It is the same class but was not one of the 13 named items; I stayed inside the named list.
- `wv2_get_source` still deliberately leaks its BSTR (pre-existing probe behaviour, named in
  `34_slots.c`). Changing it would alter the probe's contract.
- A notification or WebView2 callback that never arrives leaves its parked entry/handler allocated
  until process exit (16 handler objects maximum on Windows). A hard cap with an explicit "abandoned"
  status is a policy decision, not a mechanical fix.
- New `g_dlg_error = 5` has no named mapping in the TypeScript dialog adapter. No adapter change was
  needed for correctness; a named reason is a product decision.
- `guard.test.ts` counts were resolved, not deferred: a per-file diff against HEAD showed only
  `src/platform/windows/shim/34_slots.c` moved them, by exactly two each. The two guarded
  `wv2_addref`/`wv2_release` helpers added for COM release on close are the legitimate source:
  `shim_object_vtbl(` 28→30 and `shim_slot_ok(vt, ` 26→28. No Windows shim part was added or
  duplicated, `shim-source.ts` is unchanged at HEAD, and the Linux shim lane's modified C files
  are not in the Windows shim unit. The derived assertions and their comments now match; guard
  suite passes 13/13.
- Full `bun test` still has five reds in files outside this wave: `src/cli/package/format.test.ts`
  (2), `src/config` reference-page table, the perf-stats control test, and
  `src/packaging/extension-bindings.test.ts` ("the generated module type-checks with the real
  checker", 41.8 s under suite load). That last one passes alone (14/14 in 324 ms) and was not
  touched here.

## Only a real WebView2 or GUI run can prove

- Actual AddRef/Release balance on WebView2 objects across repeated real open/close cycles, and that
  a real WebView2 callback arrives exactly once on the same thread with the handler pointer we gave.
- That UserNotifications and WebKit copy a global block by pointer and call `invoke` once, which is
  what keeps a parked entry/handler valid until its late callback.
- Real notification authorization/delivery status on a bundled and an unbundled process; no
  notification was posted here.
- A real extended-length Windows path through comdlg32 and a real `IPreviewHandler::SetRect`
  refusal; the C logic is proved against a fake vtable and a stub conversion, not the OS.
- Windows shim compilation on Windows itself (the helpers were compiled here against a fake Win32
  vtable runtime, not against `WebView2Loader.dll`).

## Gate

```
✓ No type errors in 5 files [124.07ms]
Ran 15 tests across 3 files. [107.00ms]
check:lines  PASS  no file exceeds 200 lines under src, scripts, examples, site, templates
```

## Added — Windows keychain target collision

**Finding.** `48_keychain.c` built the Credential Manager target as `service + "\" + account` and
`keychain.ts` rejected backslashes. Two identities — service `accounts\work` / account `token` and
service `accounts` / account `work\token` — named the same target, so a write through one could
overwrite the other and get/delete/list could answer the wrong logical credential.

**Change.** `49_keychain_target.c` (new, joined into the same C unit by `keychain-ffi.ts`) escapes
each component by doubling its backslashes before joining with one literal separator. The two pairs
now map to `accounts\\work\token` and `accounts\work\\token`. `kc_prefix` builds the escaped service
prefix for `CredEnumerateW`, and `kc_escape_wide` collapses doubled backslashes in a listed account,
so `list` answers the caller's original name. `keychain.ts` no longer throws on backslashes and
passes names through unchanged. Scratch buffers are file scope: doubling can reach 4096 bytes, the
measured PE frame limit.

**Compatibility evidence from HEAD, not memory.** `git show HEAD:src/platform/windows/keychain.ts`
rejects both fields before any native call: line 38 is
`if (service.includes("\\") || account.includes("\\")) {` and line 39 is
`throw new Error("keychain: a service or account may not contain a backslash on Windows");`
with `assertName` called by set/get/delete/list at lines 48, 60, 82 and 91. HEAD's plugin layer
(`src/plugins/keychain.ts:63-117`) validates only non-empty and no-NUL, then calls that adapter, so
a page could not store a backslash name through the supported path. The finding's "neither field
rejects a backslash" describes the C builder alone; the adapter rejection was the second gate.

**Old-format entries.** No credential written by the supported adapter is orphaned. A name with no
backslash produces the exact same UTF-16 target as before, so those entries still read, delete and
list; `keychain-legacy.test.ts` writes `app\token` straight into a fake credential store the way the
old C builder did and proves the new `get` returns `old-secret` and `delete` removes it. A name with
a backslash could not have been stored through the adapter, as the HEAD lines above show; only a
direct C call bypassing the adapter could have written such an ambiguous legacy target, and that
target is not retrievable under the new escaped name. No supported data is lost and no migration
step is needed, so no legacy fallback was added — a fallback would have to guess which of the two
colliding identities a raw target belonged to.

**Tests.** `keychain-target-c.test.ts` compiles the real encoder against a stub UTF-16 converter and
asserts the two colliding targets differ, that an ordinary `app`/`token` target is byte-identical to
the old `app\token`, and that both account forms round-trip through prefix + unescape.
`keychain-target.test.ts` drives the adapter with a recording shim and asserts both colliding pairs
and an ordinary pair reach set/get/delete/list with their original names. `keychain-legacy.test.ts`
drives the whole 48+49 C unit against a fake advapi32 store and proves an old-format entry is still
found. **Failing first:** the same collision driver against HEAD's `48_keychain.c` returned `100` —
both pairs produced one target.

**Other derived harnesses updated (no behaviour change).** `keychain-access-denied.test.ts` now
compiles the 48+49 C parts together, and `keychain-ffi.ts` still writes the combined C unit through
the exact `writeFileSync(file, keychainSource)` path the refusal test pins. No Windows shim part was
added to `shim-source.ts`; the new file belongs only to the keychain unit.

**Behaviour changes.** Backslashes in a service or account now work instead of throwing
`keychain: a service or account may not contain a backslash on Windows`. Two previously colliding
identities now address different credentials. No-backslash names, targets, statuses and list output
are unchanged. Changelog entry: "encode Windows keychain service and account separately so
backslashes no longer make credentials collide".

**Gate for the added item**

```
✓ No type errors in 10 files [89.97ms]
Ran 27 tests across 6 files. [96.00ms]
check:lines  FAIL  2 file(s) exceed 200 lines: src/plugins/updater-archive.ts (204), src/runtime-plugins.ts (201)
```

Both line-cap offenders belong to other lanes and were added after this lane's last green run; every
file touched here stays under 200 (`keychain-ffi.ts` is exactly 200). Not edited.
