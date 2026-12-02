# Verify — process, downloads and environment cluster

Scope: findings 2, 3, 4, 11, 12, 13, 22, 24, 26 of `00-findings.md`, tree at `eef278f`.
All verdicts are from source reading only: no app launch, GUI, process spawn for a hang, e2e, commit or push.

Verdict table: finding | verdict | severity (mine) | decisive file:line | one-line reason

| 2 | confirmed but overstated | Low | `src/plugins/sidecar-control.ts:85-88`, `src/bridge/server/events.ts:21,104` | Per-chunk events real; the bridge queue is capped, so no unbounded bridge/listener growth. |
| 3 | confirmed | Low | `src/plugins/sidecar-control.ts:85-88`, `src/plugins/sidecar-types.ts:95-99` | Both streams use one callback and the payload has no stream field; documented and tested. |
| 4 | confirmed | Low | `src/plugins/sidecar-control.ts:71`, `src/plugins/sidecar-process.ts:14-20` | Spawn omits `cwd` though the spawner passes it through to `Bun.spawn`. |
| 11 | confirmed | Medium | `src/plugins/child-env.ts:15-18`, `src/runtime-host.ts:96-100` | Only the bridge token is removed; every other inherited variable, including the dev handshake path, survives. |
| 12 | confirmed | Medium | `src/platform/darwin/shim/downloads/api.c:70`, `src/platform/darwin/shim/downloads/delegate.c:55-56` | Only in-flight starts are capped; a start with no free result slot is silently untracked. |
| 13 | confirmed | Low | `src/platform/darwin/downloads.ts:47-52,70,78-79` | The reservation set is module-level and has no removal path; the 64-row cap is a different map. |
| 22 | confirmed | Medium | `src/child-reap.ts:27-31,45-59`, `src/plugins/shell.ts:76-83` | Reap and kill address one pid; neither spawn creates a group or Job Object. |
| 24 | confirmed but overstated | Low | `src/plugins/shell-stream.ts:52-62`, `src/plugins/sidecar-control.ts:87-92` | Idle-pipe hang is already fixed; a continuous writer still defeats the quiet window and sidecar readers are never cancelled. |
| 26 | confirmed | Low | `src/plugins/downloads.ts:81-83`, `src/platform/darwin/downloads.ts:142-144` | `installed` is set before a native install that can throw, so the next command skips installation. |

Counts: 7 confirmed, 2 confirmed but overstated, 0 wrong, 0 already fixed as whole findings, 0 unprovable here.
The 0.2.32 changes did land on findings 11 and 24, but only the narrow token leak and the idle-pipe hang;
the broader claims below survive. The 0.2.32 "download bound" was the 64-row history cap
(`src/plugins/downloads.ts:35,54-66`), not the C slot accounting in finding 12.

## 2 — unbounded sidecar output

`streamText()` reads each chunk and calls the callback with no byte, line or rate limit
(`src/plugins/sidecar-process.ts:28-36`); `sidecar.spawn` emits one `sidecar-stdout` per chunk
(`src/plugins/sidecar-control.ts:85-88`). Shell output instead keeps a 500-line, 8192-char-per-line ring
(`src/plugins/shell-stream.ts:8-9,99-113`) and only emits kept lines (`src/plugins/shell-stream.ts:129-136`, used at `src/plugins/shell.ts:92-99`).
Reachability is gated: the plugin is always registered (`src/runtime-plugins.ts:64-67`) but a spawn needs a
declared binary (`src/plugins/sidecar-control.ts:39-52`) and a capability grant (`src/config/types.ts:90-95`).
The consequence is overstated: `EVENT_HIGH_WATER_MARK = 256` and the `desiredSize <= 0` drop
(`src/bridge/server/events.ts:21,99-106`) bound buffered frames per subscriber, and the sidecar keeps no
history, so a flood costs CPU and serialisation, not unbounded memory in the bridge or listeners.
Smallest fix: reuse `createLineRing` per live sidecar and emit only kept lines, or cap chunks per spawn.
Test needed: yes — no test emits more than the ring limit; `src/plugins/sidecar.test.ts:66-81` only checks that
both streams arrive.

## 3 — stdout and stderr indistinguishable

Both reads call the same `stdout` closure at `src/plugins/sidecar-control.ts:85-88`, and `SidecarStdout`
has only `id`, `name`, `text` (`src/plugins/sidecar-types.ts:95-99`). The guide states this explicitly
and tells consumers to distinguish by content (`site/app/docs/guides/sidecar/page.mdx:46,49`), and
`src/plugins/sidecar.test.ts:72-79` asserts both texts on `sidecar-stdout`. Any page with the grant can
hit it; it is a documented API limitation, not a privilege problem.
Smallest fix: add `stream: "stdout" | "stderr"` to the payload at the two emit sites and to the type.
Test needed: yes — change the existing test to assert the field; no such assertion exists now.

## 4 — no explicit sidecar working directory

`spawnChild([target, ...argv], { env: childEnv() })` supplies only `env`
(`src/plugins/sidecar-control.ts:69-71`). The spawner supports `cwd` and forwards it to `Bun.spawn`
(`src/plugins/sidecar-process.ts:13-20`, `src/plugins/sidecar-types.ts:21-24`), so the child inherits the
runtime's cwd rather than the declared binary directory from `defaultSidecarDir()`
(`src/plugins/sidecar-locate.ts:34-41`). A sidecar resolving resources relative to its executable can
work in dev and fail in a packaged app whose cwd differs; it needs a `sidecar.spawn` grant and a
declared name (`src/plugins/sidecar-control.ts:39-52`).
Smallest fix: pass `cwd: dir` in `src/plugins/sidecar-control.ts:71`, optionally as an injectable option.
Test needed: yes — the fake capture at `src/plugins/sidecar-control.test.ts:139-147` records only `env`.

## 11 — inherited environment beyond the bridge token

`childEnv()` copies all of `process.env`, applies an overlay, then deletes only `CRUST_BRIDGE_TOKEN`
(`src/plugins/child-env.ts:15-18`); both spawn sites use it (`src/plugins/shell.ts:76-83`,
`src/plugins/sidecar-control.ts:69-71`), and both return child output to the page
(`src/plugins/shell-stream.ts:129-136`, `src/plugins/sidecar-control.ts:85-88`).
`shell-env.ts:9-31` blocks only page-supplied injection variables; it does not filter inherited ones.
`publishDevHandshake()` additionally puts every window token in a file and exports its path as
`CRUST_DEV_FILE` (`src/runtime-host.ts:84-102`), which `childEnv()` also leaves in place.
Reachability needs a shell grant plus an allowlisted utility that prints env, or a declared sidecar that
does; the tests themselves use `printenv` (`src/plugins/child-env.test.ts:43-53`).
Smallest fix: build the child environment from an explicit allowlist and remove `CRUST_DEV_FILE`.
Test needed: yes — `src/plugins/child-env.test.ts:28-40` pins only token removal and overlay behaviour.

## 12 — native slot accounting beyond 32 downloads

There are 32 slots (`src/platform/darwin/shim/downloads/prelude.c:20,29-30`) and `dl_start` gates only
`dl_started_count >= DL_SLOTS` (`src/platform/darwin/shim/downloads/api.c:67-70`), which counts starts
whose completion has not fired (`src/platform/darwin/shim/downloads/api.c:85`,
`src/platform/darwin/shim/downloads/delegate.c:54`). After 32 downloads become active the count is back
to zero, so another `dl_start` succeeds and returns a token (`api.c:82-88`), JS records it
(`src/platform/darwin/downloads.ts:151-155`, `src/plugins/downloads.ts:132-148`), but `dl_start_done`
finds no free slot and returns before setting the delegate or cancelling
(`src/platform/darwin/shim/downloads/delegate.c:55-61`). No sink event ever arrives; cancel also fails
because `dl_cancel` finds no slot (`src/platform/darwin/shim/downloads/api.c:91-94`). The page sees a
successful start for an untracked download.
Smallest fix: reject in `dl_start` when `dl_free_slot() < 0`, or on the no-slot path in
`dl_start_done` cancel and report failure to JS.
Test needed: yes — `src/platform/darwin/downloads-ownership.test.ts:25-51` covers out-of-order
completions only; a C probe must fill 32 slots and assert the 33rd start is refused.

## 13 — macOS destination reservations

`reserved` is module-level and its comment says "Never pruned"
(`src/platform/darwin/downloads.ts:47-52`); `uniquePath()` adds at lines 70 and 78-79, with no
`reserved.delete` anywhere in the file. The 64-row cap is in the plugin's unrelated `entries` map
(`src/plugins/downloads.ts:35,54-66`). Failed and cancelled downloads also reserve a path at the ASK
sink (`src/platform/darwin/downloads.ts:114-121`) even though their partial file is later removed
(`src/plugins/downloads.ts:97-101`). Growth is real but needs repeated `downloads.start` grants and is
small per entry, hence Low.
Smallest fix: release the reservation on settled events from the adapter sink
(`src/platform/darwin/downloads.ts:123-130`), or bound it as an LRU.
Test needed: yes — `src/platform/darwin/downloads.test.ts:20-29` pins uniqueness only.

## 22 — descendants survive shutdown

`TrackedChild` is one pid (`src/child-reap.ts:12-18`), `trackChild()` registers it (lines 27-31) and
`reapChildren()` calls `child.kill(signal)` on that pid only (lines 45-59). Exit/signal handlers use the
same path (lines 67-78). Both spawn sites use plain `Bun.spawn` with no `detached`
(`src/plugins/shell.ts:76-83`, `src/plugins/sidecar-process.ts:13-20`); the only `detached: true` in the
tree is the unrelated perf CLI (`src/cli/perf/command.ts:83-98`). A grandchild that inherits no tracked
handle survives the direct child's kill and app quit. Tests cover a direct child that traps SIGTERM
(`src/plugins/shell-reap.test.ts:22-24`, `src/plugins/sidecar-reap.test.ts:168-181`), not a descendant.
Smallest fix: `detached: true` on POSIX with `process.kill(-pid, ...)` in reap/kill, and a Windows Job
Object; apply to both spawn paths. The POSIX absence is source-provable; a Windows Job Object fix needs
a Windows CI check that a grandchild is gone after app quit.

## 24 — shell drain after exit and sidecar readers

The 0.2.32 quiet-window fix already removed the idle-holder hang: `createQuiet()` re-arms on chunks and
releases on EOF (`src/plugins/shell-stream.ts:35-62`), partial lines are flushed on settle
(lines 155-159), and `src/plugins/shell-output.test.ts:18-44` proves `output()` settles while a sleeping
descendant holds the pipe. What remains: there is still no absolute drain deadline, so a descendant that
writes continuously keeps every waiter's timer re-armed and `output()` never resolves
(`src/plugins/shell-stream.ts:65-73`, `src/plugins/shell.ts:119-121`). Sidecar readers are also not
cancelled: `streamText()` has no abort path (`src/plugins/sidecar-process.ts:23-37`) and `finish()` only
deletes the registry entry (`src/plugins/sidecar-control.ts:89-106`), so output can continue after
`sidecar-exit` — a behaviour the docs state is allowed (`site/app/docs/guides/sidecar/page.mdx:49`).
Both need a spawn grant. Because the common idle case is fixed and the surviving case needs an actively
writing descendant, severity drops to Low.
Smallest fix: bound the post-exit drain from the exit moment while still flushing buffered bytes, and
cancel both sidecar readers after a bounded grace.
Test needed: yes — a continuously writing descendant test and a test asserting no sidecar events after
the cancellation window; existing tests cover only idle holders.

## 26 — downloads install flag

`installed` starts false (`src/plugins/downloads.ts:51`) and `install()` sets it true before calling
`native.install` (`src/plugins/downloads.ts:80-84`) with no catch or reset. That call can throw: the
Darwin adapter throws if `dl_install` returns 0 (`src/platform/darwin/downloads.ts:138-145`),
and `ensure()` can throw before it (lines 107-110). Every later command skips installation because of
`if (installed || !native) return` (`src/plugins/downloads.ts:82`), leaving a plugin that answers but
has no delegate. A `downloads` grant reaches `install()` via `list`, `start` or `setDirectory`
(lines 107-131, 182-189).
Smallest fix: assign `installed = true` only after `native.install(...)` returns.
Test needed: yes — no test makes an adapter's `install` throw; `src/plugins/downloads.test.ts:28-41`
uses the always-succeeding fake (`src/plugins/downloads-fake.ts:36`).
