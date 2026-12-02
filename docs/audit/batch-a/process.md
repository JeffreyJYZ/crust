# Audit — process plugins (shell, sidecar, pty, downloads, child-env)

Commit audited: `1b626a0` (wave 4). Re-verified against tree HEAD `dca3a24`; every finding below still
reproduces at HEAD. Scope: `src/plugins/shell*`, `sidecar*`, `pty*`, `downloads*`, `child-env.ts`, and
the `envPassthrough` config keys added with them.

Angle: the honest app this batch breaks. Each item is a reproduction, not a reading.

---

## P1-1 — the drain duplicates the final unterminated line

`src/plugins/shell-stream.ts:112`, with the settle callback at `:80–84`.

Every `shell.output()` and every `sidecar-stdout` for a stream whose last byte is not `\n` returns that
last line **twice**.

- `drain()` ends with `if (partial.length > 0) keep(partial)` and never clears `partial`.
- `quiet.done()` then fires `onSettle`, whose callback sees the same non-empty `partial` and calls
  `keep(partial)` a second time, then clears it.

Reproduced: `printf abc` → `stdout === "abc\nabc"`. `["abc"]` expected, `["abc","abc"]` received.
A no-newline payload also duplicated the 400-line buffered writes that the wave-4 tests cover, which is
why the existing `shell-output.test.ts` compares only the *sized* wide case (it appends `\n`).

Smallest fix: clear `partial` in the loop's final flush (`if (partial.length > 0) { keep(partial); partial = "" }`),
so the settle path is a no-op once EOF has been read.

## P1-2 — the 100 ms quiet window truncates a writer that is slower than 10 lines/sec

`src/plugins/shell-quiet.ts:12` (`OUTPUT_QUIET_MS = 100`), consumed at `src/plugins/shell.ts:79`
and `src/plugins/sidecar-control.ts:102`.

Once the direct child exits, `output()` waits on the quiet signal, not on the child. Any descendant that
writes with a gap longer than 100 ms is declared idle while still alive, and the reader is then cancelled
by `onCancel` (`shell-stream.ts:87`).

Reproduced, leader exits immediately and a descendant prints 20 rows:

| writer gap | rows kept |
| --- | --- |
| 50 ms | 20 / 20 |
| 150 ms | **1 / 20** |
| 200 ms | **1 / 20** |

So a progress reporter, a `tail`-style follower, or any batched emitter that flushes every ~150 ms loses
everything after the first line. The wave-4 comment argues the quiet window protects a *large buffer still
arriving*, but a large buffer arrives in bursts far below 100 ms; the case it actually breaks is the slow
honest writer, which no test covers. `shell-output.test.ts` only proves the continuous-writer ceiling and
the single-shot large write.

Smallest fix: keep the ceiling but make the quiet window a floor of the process's own liveness
(e.g. settle on `child.exited` + quiet, and treat a non-exited descendant's pipe as live until the ceiling),
or raise the window well past a typical flush interval. At minimum, do not cancel a reader whose stream is
still open while a descendant of the group is alive.

## P1-3 — `shell.kill` after the leader exited is a no-op, so descendants survive

`src/plugins/shell.ts:131` (`if (finished(record.child)) return { ok: true, killed: false, id }`),
`src/plugins/shell-kill.ts:36`, `src/plugins/shell-group.ts:30`.

`terminate()` and `kill` both short-circuit on the *direct child* being finished, without consulting
`groupAlive()`. A leader that exits promptly — the normal shape for `sh -c 'daemon &'` and for any
wrapper that spawns and returns — leaves the group unreachable through the plugin.

Reproduced: `sh -c '(sleep 30 & echo $! > pid); exit 0'`, then `kill({id})` →
`{"ok":true,"killed":false}` and the grandchild is still alive 600 ms later. The quit-path reaper
(`trackGroupedChild`'s `process.on("exit")`) still reaches it, so this is a leak during the run, not at
shutdown — the group survives every dev-restart and accumulates.

`sidecar-commands.ts:100` has the same shape.

Smallest fix: make the early return `if (finished(child) && !groupAlive(child))` in both call sites, which
is already the condition used inside the escalation timer (`shell-kill.ts:43`).

## P2-1 — the finished-download cap evicts a receipt the caller still holds

`src/plugins/downloads-queue.ts:41–54` (`prune()`), cap at `:16`.

`prune()` counts *every* settled row, including `finished`, and deletes the oldest past 64. A caller that
started and awaited one download and keeps its id later gets `cancel` answering
`downloads.cancel: no download "dl-1"`, and `list()` no longer mentions it. `path` on the finished entry
is the only handle to the file, so the row's eviction also loses the record of what was written.

Reproduced: one finished download, then 69 more finished ones → the held id is gone from `list()` and
`cancel(held)` throws `no download "dl-1"`.

`downloads.ts:32`'s comment claims "Live rows are never evicted: a caller is waiting on them" — true for
`downloading`, false for the finished receipt a caller is equally waiting to read.

Smallest fix: prune only rows the caller has observed, or keep a small never-evicted ring of recent
finished ids; the cheap version is to raise the cap for `finished` (the real memory is the path string)
and keep aggressive pruning for `failed`/`cancelled`.

## P2-2 — the sidecar ring stops emitting at 500 lines while the ring keeps the newest

`src/plugins/shell-stream.ts:26–32` (`push()` returns `undefined` once full), used as the sidecar emit
budget at `src/plugins/sidecar-control.ts:108–110`.

`push()` answers `undefined` for every line after the ring is full, and `drain`'s `keep()` calls
`onKept` only when the answer is not `undefined`. So for a sidecar:

- the page receives lines `0..499` and then **nothing**, and
- the ring's internal content has already rotated to lines `300..799`.

Measured directly: 800 pushes → 500 emitted (`l0`…`l499`), ring holds `l300`…`l799`.

That is a regression relative to the pre-commit sidecar, which forwarded raw chunks and so delivered the
tail. A consumer parsing a build log or a daemon's JSON lines now receives a prefix and a silent stop,
with no event saying so. `sidecar.test.ts:84–94` pins exactly this behaviour (600 in → 500 events,
first `n-0`, last `n-499`) and calls it the shell's ring, so the test encodes the truncation rather than
catching it. The shell has the same shape, but there it predates the commit.

Smallest fix: emit the evicted line (`lines.shift()`) as the drop notification, or keep the "emit newest
500" semantics by returning the stored line and letting the ring evict independently.

## P2-3 — `childEnv` drops variables a normal toolchain and an interactive shell need

`src/plugins/child-env.ts:23–34` (`CHILD_BASE_VARS`).

The allowlist is `PATH HOME TMPDIR TMP TEMP LANG LC_ALL SHELL USER SystemRoot`. Missing from it, and not
covered by any test:

- **`SSH_AUTH_SOCK`** — an allowlisted `git`/`ssh` cannot use the user's agent, so an honest
  `git push` over SSH prompts or fails. `HOME` alone does not restore key auth.
- **`LOGNAME`** — login shells and several tools derive the user from it; `USER` is present but
  `login(1)`/`su` paths read `LOGNAME`.
- **`XDG_*`**, `APPDATA`/`USERPROFILE` on Windows — `USERPROFILE` is the Windows `HOME`, so a Windows
  child starts with no profile directory at all.

This is the intended trade (the commit is explicit that unlisted names do not cross), but the migration
note only offers `envPassthrough` and the docs (`site/app/docs/reference/config/page.mdx`) do not name
these as the common additions, so an app that upgraded has no hint which list to add. The break is real
and silent: `printenv` is the only way to notice.

Smallest fix: add `LOGNAME` and `USERPROFILE` to the base list (both are identity, not secret), and
document `SSH_AUTH_SOCK` plus `XDG_*` as the expected `envPassthrough` entries next to the key's own docs.

## P3-1 — the always-removed secret check is case-sensitive on a case-insensitive platform

`src/plugins/child-env.ts:46,56` and `src/config/validate-env-passthrough.ts:26`.

Both compare with `Array.includes(name)` / `===`, which is exact-case. `shell-env.ts` deliberately folds
case for exactly this reason (`INJECTION_FOLDED`, with a comment that Windows environment names are
case-insensitive). The passthrough path does not.

On Windows a config naming `crust_bridge_token` passes the `NAME` regex, is not matched against
`CHILD_SECRET_VARS`, and `process.env["crust_bridge_token"]` resolves case-insensitively to the bridge
token — so the secret is copied into the child and is printable. Not reproducible on this machine; the
reasoning is structural and the sibling module already solved it.

Smallest fix: fold both sides to upper case in `childEnv` and in the validator, the way `shell-env.ts` does.

## P3-2 — a PTY shell loses its locale and agent, not its usability

`src/plugins/pty.ts:102` (`childEnv({ TERM: "xterm-256color" }, options.envPassthrough)`).

`TERM` is added, and `PATH`/`HOME`/`SHELL`/`USER`/`LANG` are in the base list, so a plain interactive
shell does work. What it loses is `SSH_AUTH_SOCK` and `LOGNAME` (P2-3), so inside an embedded terminal
`git push` over SSH and any prompt relying on `LOGNAME` misbehave. No scrubbing defect: the shell itself
stays usable. Downgraded to a note under P2-3 rather than a separate bug.

---

## Checked and clean

- **Process-group kill cannot reach the app or a recycled pid** on the tested path. `detached: true` gives
  the child its own pgid (`pid=96916 pgid=96916` against app `96913`), so `-pid` never names the app's
  group. `groups` is a `Set<GroupChild>` keyed by the child object, not by a stored numeric pid, and
  `groupAlive`/`signalGroup` read `child.pid` at call time, so a recycled pid is only reachable if the
  child object outlives its process *and* the number is reused — the poll loop deletes the object once
  `groupAlive` is false, which bounds it to a 200 ms window and a dead group (`kill(-pid, 0)` fails for a
  pgid with no members). Not dismissible, but not demonstrated.
- **The download cap does not delete a file the user asked for.** `removePartial` reads `partialPath(id)`,
  which the adapter pops and returns only for an unfinished entry; a finished entry's `path` is never
  handed to `rmSync`. Confirmed by reading `downloads-queue.ts` and `downloads.ts:98`.
- **`envPassthrough` cannot smuggle a secret back through the overlay** on macOS/Linux: `childEnv` applies
  the secret filter after the overlay (`:55–57`), and `child-env.test.ts:43` proves both the overlay and
  the passthrough are filtered. The only hole is the Windows case-fold above.

## Files

- `src/plugins/shell-stream.ts`, `shell-quiet.ts`, `shell.ts`, `shell-kill.ts`, `shell-group.ts`
- `src/plugins/sidecar-control.ts`, `sidecar-commands.ts`
- `src/plugins/downloads-queue.ts`
- `src/plugins/child-env.ts`, `src/config/validate-env-passthrough.ts`
- Tests that encode rather than catch: `shell-output.test.ts`, `sidecar.test.ts:84`
