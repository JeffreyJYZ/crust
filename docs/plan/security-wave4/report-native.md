# Report — native crash, snapshot and find slots

Lane owns findings 37 and 38. No app launched, no GUI run, no e2e, no commit or push. Files changed:
`shim/crash_install.c`, `shim/snapshot_ids.c`, `shim/snapshot.c`, `shim/find_ids.c`, `shim/find.c`,
`crash.ts`, plus four new test files.

## 37 — crash dispositions

**Verified mechanism, restated without the overstatement.** The verify lane found no fd corruption:
on a partial install `cr_fd` stays `-1` and `crash.c:84-85` takes `_exit(70)`; no handler ever writes
to a closed fd. The real defects are ownership and state: arm replaced five prior dispositions
without saving them, disarm installed `SIG_DFL`, and a failed third `sigaction` left the first two
crust handlers armed with an empty, closed record path.

**Change.** `crash_install.c` now keeps the whole `struct sigaction` (handler, mask, flags) for the
five signals in `cr_saved_actions`. Arm saves each disposition as it installs, and on a refusal
restores the already-installed ones in reverse order before closing the fd. Disarm restores the
saved dispositions first, then clears `cr_fd` and closes the record; it returns the count of signals
it could not restore. `crash.ts` now says "dispositions saved at arm time" instead of "default".

**Test.** `src/platform/darwin/crash-restore.test.ts` recompiles the imported C text with `sigaction`
redirected to an in-memory disposition table. It asserts (a) a sentinel handler and its flags survive
arm + disarm, (b) a forced failure on the third install leaves all five signals at the sentinel and
a later disarm does not clobber them, and (c) a failed arm does not block a later one. Failing-first
was measured against the `HEAD` shim: 2 tests failed, with dispositions read back as `0` (SIG_DFL)
and as a crust handler; fixed tree: 3 pass. No real signal is installed or sent.

## 38 — completion identity

**Change.** `snapshot_ids.c` and `find_ids.c` no longer use a four-slot ring with a shared id table.
Each operation allocates a block with its id captured in the block memory; the invoke reads the id
from the block it was handed (`shot_invoke`, `find_invoke`) and frees that entry after the single
completion. Global-block copy is a pointer copy, so the id cannot be overwritten by a later request.
Early send failures release their block through `crust_shot_block_release` / `crust_find_block_release`,
called from `snapshot.c` and `find.c`.

**Choice and why.** I chose per-operation identity over refusing a new native operation while old
callbacks are outstanding. JavaScript already supersedes its older promise, and a WebKit render can
be very slow or never call back (the documented offscreen-window state). A native "busy" refusal
would turn ordinary supersession into a hard failure, and four stalled renders would make capture or
find permanently unavailable. With immutable ids the existing `answerId !== pending?.id` and
`id !== pending?.id` checks already discard stale completions, including across windows.

**Tests.** `snapshot-ids.test.ts` and `find-ids.test.ts` append C probes to the real shim sources and
invoke the minted blocks directly: five generations must yield five distinct blocks, and the oldest
completion must report id 1, not id 5. Failing-first was measured on the `HEAD` shims: both printed
`unique blocks 4 / first completion id 5`. `completion-isolation.test.ts` drives five superseded
promises through the JS layers of both features and asserts a stale id cannot settle the live
request, while its own id still can. Green tree: 5 + 2 tests pass.

## Behaviour changes

- Disarm now restores the dispositions captured at arm time instead of installing `SIG_DFL`.
  A third-party handler present before arm survives disarm.
- After a partial arm failure, previously installed handlers are rolled back instead of staying
  armed; the record fd is still left truncated and closed, and the status remains 3.
- `crust_crash_disarm` can now return a positive count when a saved disposition could not be
  restored, with reason `sigaction refused a saved disposition` instead of `disarmed`.
- Capture/find calls after four supersessions are no longer silently misattributed: each render owns
  its block. No supported call changes shape or status; the native completion contract is unchanged.
- Changelog entries: "restore pre-arm signal dispositions on disarm and roll back partial arms";
  "stop superseded snapshot/find completions from answering later requests".

## Not fixed, needs a decision

- A handler installed by another library *after* arm is still replaced by the saved disposition on
  disarm. Guarding that needs a current-disposition check and a status rule for "someone else owns
  this signal now"; I left that contract alone because it changes the disarm API's meaning.
- Disarm reporting a nonzero restore count is new; the crash adapter already surfaces any nonzero
  status as a partial disarm, so no caller change was needed.

## Only a real GUI run can prove

- Kernel behaviour of the real `sigaction` restore with a genuine third-party handler. The C logic is
  proved against an in-memory table; no process was signalled here.
- That WebKit copies a global completion block by pointer and calls it exactly once, which is what
  keeps the allocated entry valid until invoke and makes the free safe. A second invoke would read a
  freed entry; WebKit's once-only completion contract is the assumption.
- That a real late `takeSnapshot` or `findString` completion cannot settle a live promise end to end.
  The C probe proves id attribution and the JS tests prove the id check; WebKit itself was not driven.

## Gate

- `bun check <touched TS files>` → `✓ No type errors in 26 files [225.64ms]`
- `bun test <owned files plus their test files>` → `71 pass / 0 fail; 217 expect() calls; [1.51s]`
- `bun run check:lines` → `check:lines  FAIL  4 file(s) exceed 200 lines` — all four are in another
  lane's `src/platform/**` set (`browser.ts` x3, `window-adapter.test.ts`); none is mine. My largest
  touched file is `shim/snapshot.c` at 189 lines.
