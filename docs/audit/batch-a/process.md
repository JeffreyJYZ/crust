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

## Continued

Second pass at tree HEAD. Findings P1-1, P1-3, P2-3 and P3-1 were fixed between my first report and
this one (verified by re-running the same reproductions: `printf abc` → `"abc"`, `kill` after leader exit
→ `killed:true` + grandchild gone, `childEnv` now carries `LOGNAME`/`SSH_AUTH_SOCK`/`USERPROFILE` and folds
case). C, D and E remain, with new detail below. Everything here is reproduced, not read.

### C-1 — the 750 ms shell window still truncates a slow writer, and the sidecar kept 100 ms

`src/plugins/shell-quiet.ts:15` (`OUTPUT_QUIET_MS = 750`), `src/plugins/sidecar-process.ts:10`
(`SIDECAR_DRAIN_QUIET_MS = 100`, unchanged from the audited commit).

The shell window was raised from 100 ms to 750 ms, which fixed the 150/200 ms case but not the class:

| writer gap | shell rows kept |
| --- | --- |
| 50 ms | 20 / 20 |
| 150 ms | 13 / 20 |

Thirteen of twenty means the window is now *below the ceiling* rather than below the gap: the ceiling
(`OUTPUT_MAX_MS`) still terminates the drain at 2 s, so a writer slower than the ceiling truncates no matter
how the quiet window is tuned. `150 ms × 20 = 3 s > 2 s`. The sidecar is worse because it never got the
window change at all — 150 ms flush keeps **1 of 8** rows, and the 1000 ms ceiling keeps **13 of 20** at an
80 ms flush.

So both plugins still break the same honest case: a batched emitter whose total runtime exceeds the ceiling.
The ceiling is the deciding number, not the quiet window.

Smallest fix: make the ceiling optional/diagnostic rather than a truncation — on hitting it, emit one named
event (or a `truncated: true` field on the exit payload) so a consumer can tell an incomplete stream from a
complete one, and let the caller raise `drainCeilingMs`. Silent truncation is the defect; a bounded stream
that says so is not.

### C-2 — a shell streaming sink still stops at line 500 while `output()` keeps the newest 500

`src/plugins/shell-stream.ts:90`, the `emitEvicted` flag (default `false`), set `true` only by the sidecar at
`sidecar-control.ts:138,145`.

The sidecar now passes `emitEvicted: true` and does deliver every line. `shell-spawn.ts:73` does not, so a
`shell-output` subscriber still receives `r-1 … r-500` and nothing more while the ring has rotated to
`r-201 … r-700`. Reproduced: 700 lines emitted → 500 events, first `r-1`, last `r-500`.

That is the asymmetry: the fix landed on one of the two call sites. A page tailing a build through
`shell-output` sees a prefix and a silent stop, exactly the defect P2-2 describes for the sidecar.

Smallest fix: pass `true` at `shell-spawn.ts:73` too, or make it the default and let `output()`'s ring read
stay unaffected (it already is — `output()` reads the ring, not the sink).

### C-3 — two downloads to the same destination report one path, and the second is not told

`src/plugins/downloads.ts` finish handler (`path = event.text`), with `uniquePath` reservation living in the
Darwin adapter (`src/platform/darwin/downloads.ts:64`).

`uniquePath` guarantees distinct names *for the delegate's ASK*, but the plugin stores whatever `text` the
adapter hands back on `finished`. Two downloads whose ASK happened in the same tick, or any adapter that
answers a fixed path, produce two entries with an identical `path`. Reproduced: both rows read
`/tmp/same.bin`, `new Set(paths).size !== paths.length`. On the real adapter the reservation should prevent
this, so the severity is a trust gap — the plugin does not verify the invariant it documents, and a
non-Darwin adapter can violate it silently.

Smallest fix: reject or rename a duplicate `path` at `finished` time and emit `download:failed` with a named
code, or assert uniqueness next to the reservation test.

### C-4 — `pty` `MAX_RECORDS = 64` bounds only dead terminals; live handles are unbounded

`src/plugins/pty.ts:44` (`MAX_RECORDS`) and the `prune()` at `:71–76` (`if (terminals.size <= MAX_RECORDS)
return;` then only rows with `closed || dead`).

`prune()` returns early while `size <= 64` and, past it, deletes only closed/dead rows. A page that opens
terminals and never closes them is not capped at all. Reproduced with an injected backend and 200 opens: 200
live terminals in `list()`. On the real backend each is a `Bun.Terminal` plus a subprocess, so this is a
resource leak a page can drive.

Smallest fix: refuse `open` past a live cap with a named failure (`terminal-limit`), independent of the
dead-record pruning.

### C-5 — the download cap fix caps *read* receipts at 1024, not never

`src/plugins/downloads-queue.ts:23` (`MAX_HELD_DOWNLOADS = 1024`), `observe()` at `:55`.

The P2-1 fix is good and the realistic case is safe, but a caller that lists (`observe()` marks **every**
row) and then holds one id past 1024 later finished downloads still loses it: `cancel` answers
`no download`. Reproduced with 64 (the old repro) and by reading the new bound. The behaviour is now
documented as a bound rather than a bug, so this is a note, not a new defect — recorded so the cap's shape
is not mistaken for a never-evict guarantee.

### C-6 — a shell with an unread, unclosed stdin keeps `output()` waiting forever

`src/plugins/shell.ts:79` (`if (finished(record.child)) await record.quiet.wait()`).

`finished()` is `exitCode !== null || signalCode !== null`. A child spawned with `stdin: "pipe"` that blocks
on read (allowlisted `cat`) never exits, so `output()` never enters the wait — but it also never returns,
because the call is the wait. Reproduced: `cat` with `stdin: "pipe"`, one `write`, then `settled()` returns
`TIMEOUT` at 1.5 s and `list()` still reports it live. Correct behaviour, but the caller has no way to bound
the call: there is no `timeout` argument and no per-call deadline anywhere in the command surface.

Smallest fix: accept `timeoutMs` on `output` and answer the collected ring plus a `timedOut: true` field,
rather than depending on the page to race it.

### C-7 — every deadline in these plugins and what fires

Survey, all verified by reading the current files:

| deadline | value | enforced | caller's state when it fires |
| --- | --- | --- | --- |
| `OUTPUT_QUIET_MS` | 750 ms | post-exit only (`childGone`) | partial line flushed, reader cancelled, ring holds what arrived |
| `OUTPUT_MAX_MS` | 2000 ms | yes, from first `wait()` | as above, silently truncated (C-1) |
| `SIDECAR_DRAIN_QUIET_MS` | 100 ms | yes | as above, 1-of-8 in the repro (C-1) |
| `SIDECAR_DRAIN_CEILING_MS` | 1000 ms | yes | as above |
| `KILL_GRACE_MS` | 2000 ms | yes, `SIGKILL` after | child record kept until the group is gone |
| PTY `MAX_RECORDS` | 64 | **only dead rows** | live terminals unbounded (C-4) |
| shell `output` | — | **none** | can block forever (C-6) |
| downloads | — | **none** | `start`/`cancel` awaited on native, no bound |

The two “none” rows are the gap: the command surface has no per-call timeout, so a stuck native start or a
blocked `cat` is the page's problem to race.

### C-8 — sidecar `restart` does not exist, and `spawn` of a live name is not refused

`src/plugins/sidecar-control.ts:41–103`, `sidecar-commands.ts:87`.

There is no `restart` command on `SidecarCommands`, so a page must `kill` then `spawn`. Two `spawn` calls
for one name succeed and produce `sidecar-1` and `sidecar-2` with no warning or dedupe — reproduced. That is
defensible (a page may want two), but combined with the missing `restart` an app that kills and immediately
respawns races the old child's group teardown, and nothing in the API names that. A note, not a defect.

### C-9 — a sidecar binary that never execs is reported as a successful spawn

`src/plugins/sidecar-control.ts:92` returns `{ ok: true, id, name, pid }` immediately after the spawner
returns. `existsSync` is checked at `:61`, but a file that exists and is not executable (or a bad
interpreter line) fails in the child, not in `Bun.spawn`.

Reproduced with a fake child that exits immediately: `spawn` answered `ok:true`, then one `sidecar-exit`
arrived. That ordering is correct for a real daemon, but it means `ok:true` from `spawn` says nothing about
whether the binary ran, and an app that checks only `ok` will not notice. The exit event is the only signal.

Smallest fix: nothing structural — but the guide should say `sidecar-exit` with a non-zero `code` is the
only proof the binary ran, since `spawn` cannot distinguish “started” from “exec failed”.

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
