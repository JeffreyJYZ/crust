# Report — filesystem, database scope, network rules

Tree: `/Users/jyz/dev/worktrees/crust/merge-main`. No commit, push, GUI or e2e was run. No files outside the assigned `fs*`, `database*` and `network*` set were changed. The other lane's read-only and 0600 work in `database-name.ts` / `database-readonly.ts` was read first and left intact.

## fs.remove / fs.rename follow symlinks

**Changed.** `entryPath()` in `src/plugins/fs-scope-path.ts` resolves symlinked ancestors but keeps the final component, so mutations address the caller's directory entry. `scopedEntry()` in `src/plugins/fs.ts` checks both the canonical target (via the existing `scoped()`) and the entry's canonical parent. `remove` uses `lstat` and `unlink` for a final symlink, so even `recursive: true` removes the link; ordinary paths still use `rm`. `rename` uses the entry path at both ends, so a symlinked destination entry is replaced, not written through.

**Decision, documented in code.** "Inside the scope" means both the resolved target and the entry's parent are inside. A link whose target is outside is refused with `outside-scope`; it is never used as a handle on that target. A link to an inside target is removed, renamed or replaced as a link, and the target is untouched. The unscoped default still permits all entries, matching shipped apps.

**Proof.** New `src/plugins/fs-symlink-mutation.test.ts`, 7 cases: `remove` deletes an in-scope link and keeps its file; `remove` with `recursive: true` deletes the link, not the linked directory; an out-of-scope target is refused and both sides survive; a dangling link is deleted as an entry; `rename` moves the link and keeps its target; a symlinked destination is replaced by a regular file while the old target survives; a destination linking outside is refused. Before the fix, 5 of these failed: the target was deleted or moved, or the destination stayed a symlink.

## Database scope TOCTOU

**Changed.** `ensureDatabaseFile()` now canonicalises, checks containment, then creates, chmods and **returns the canonical path**. SQLite in `src/plugins/database.ts` opens that returned path, so the checked path is the opened path. The `database.open` answer still reports the name-derived path (`databaseFile(name, options)`), so the existing public result shape and its test are unchanged. `guardSql()`'s ATTACH rewrite also receives the canonical path, which is the same rule applied to a second open.

**Proof.** New `src/plugins/database-toctou.test.ts` hooks `realpath` so the approval sees the in-scope `decoy.sqlite` but the symlink is repointed at an out-of-scope `secret.sqlite` before the file is opened. Two assertions: `ensureDatabaseFile()` returns the decoy's canonical path, and a plugin `open` + `query` reads `DECOY`, not `SECRET`. Both failed before the fix (the old code returned and opened the raw `linked.sqlite`, which then pointed at the secret). The 0600 and readonly tests still pass.

**Why the window closes.** The caller's name is never handed to SQLite. Any symlink present when the check runs is resolved into the path that is opened, so flipping the caller's name after the check cannot redirect the open. Residual: a writer with direct filesystem write access to the data directory could replace the canonical file itself in the interval between check and open; crust exposes no symlink-creating command, so that actor is outside the page-facing threat model (see "not fixed").

## Network rule count

**Changed.** `NETWORK_RULE_LIMIT = 256` and `NETWORK_RULE_BYTES_LIMIT = 1024 * 1024` added to `network-types.ts` and exported from `network.ts`. `readRules()` refuses a submission above either cap with a `bad-request` whose message names the numeric limit; the byte budget sums pattern, body and type text. The count is checked before the array is walked, so the synchronous per-request `rules.find` walks at most 256 rules; 256 × 2048 pattern bytes also fit inside the byte budget.

**Proof.** New `src/plugins/network-limits.test.ts` tests both boundaries from each side: 256 rules accepted and 257 refused with a message naming 256; eight rules of 131071-byte bodies plus one-byte patterns accepted at exactly 1048576 bytes, and one extra byte refused with a message naming 1048576. A refused set leaves the previously stored rules intact. Before the fix both refusal tests failed (the oversized sets were accepted and stored).

## Behaviour changes

- `fs.remove(link)` and `fs.rename({ from: link })` now delete/move the symlink entry, not its target; a link whose target is outside the scope is refused instead of silently being used to reach that target.
- A symlinked `fs.rename` destination is replaced by the source entry instead of being resolved and overwritten through.
- `ensureDatabaseFile()` (exported helper) returns the canonical path; a database name that is an in-scope symlink now opens and ATTACHes the resolved file. `database.open`'s page-visible `path` answer is unchanged.
- `network.setRules` now refuses more than 256 rules or more than 1 MiB of pattern/body/type text with `bad-request` naming the limit. Valid sets below the caps are unaffected.

## Not fixed, needs a decision

- Direct local write access to the app data directory can still race the canonical database file between check and SQLite's open. Closing that needs a no-follow open handed to SQLite (for example an fd path), which is not portable across the three platforms. The page-facing symlink substitution is fixed. Say if the local-writer actor is in scope.

## Deliberately not changed

- Per-pattern length, wildcard count, body size and log limits were left as they were; only the missing aggregate limits were added.
- `fs` read/write/mkdir/stat/list semantics and the default unscoped `fsPlugin` remain as shipped.
- The read-only guard in `database-readonly.ts` and the 0600 mode work in `database-name.ts` were preserved, not rewritten.

## Gate

```
✓ No type errors in 26 files [133.88ms]
Ran 115 tests across 24 files. [396.00ms]   (115 pass, 0 fail)
check:lines  PASS  no file exceeds 200 lines under src, scripts, examples, site, templates
```
