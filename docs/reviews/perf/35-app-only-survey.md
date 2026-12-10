# The app-only column is surveyed, and almost nothing is removable

Follow-up to `31-wall-path.md`. That trace listed app-only stages that might be deferrable. This
times each one properly, on the branch carrying the matched-span instrument, and answers whether any
of it can leave the critical path.

## Crash guard, five traced launches, medians

| step | ms |
|---|---:|
| `mkdirSync` data root | 0.20 |
| `rmSync` old record | 0.19 |
| `armGuardToken` write | 0.26 |
| `processStartTime`, dlopen plus `proc_pidinfo` | 0.33 |
| environment copy | 0.16 |
| `Bun.spawn` | 1.66 |
| `trackChild` `.exited` registration | 0.08 |
| parent `exit` hook | 0.06 |
| whole guard | 2.90 |
| arm handlers, unit bind plus sigaction and truncate | 0.50 |

The two milliseconds that looked like a wait after the spawn are not a pipe, a file read or an await:
`trackChild` is 0.08 and the exit hook 0.06. The cost is the spawn plus five synchronous calls that
must all finish before a fault could be recorded. Returning earlier would lose the startup crash
window, so the guard stays where it is.

In the matched shape this whole path runs after `run:openWindows`, inside the page's wait, so it costs
nothing on the first-frame path.

## Deep link

0.79 ms total: unit load 0.49, delegate install 0.10, adapter and argv 0.20. No wait; it is CPU and
ObjC. The 1.9 to 7.1 ms in the earlier trace came from that trace build embedding a cached release
shim without the deep-link, lifecycle, network and media symbols, so those units compiled with TinyCC
at launch. The budget's app arm embeds the fresh shim, which is why its deep link was always the
0.8 ms path. The same stale library explains the earlier crash-guard figure of 1.8 to 3.2 ms.

## Config

`src/config/load.ts:40-52` stat'ed a searched config twice, once in `findConfig` and once in
`loadConfig`. Only an explicit `configPath` is checked twice now; a searched path keeps one stat plus
the mtime stat. Worth about 0.1 ms.

## What is left, and why

Single instance, bridge start, the two user scripts, the selector preflight that relocates rather than
removes, the pinned pump tick and the embedded index are all required before the page can load.

The sum that is safely removable is under a tenth of a millisecond.

## The answer stands

The last valid matched-span run is unchanged: `appAfterSnapshotOverheadP50` 14.0 ms at load 5.81, with
per-round launch-only values of 3.0, 47.0, 13.0, 14.0 and 16.0 and one outlier named.

No re-run was possible. The first attempt was refused at load 18.45 and the machine then sat between
load 13 and 80 for over fifteen minutes while another session's Rust build held every core, one
`rustc` at 753 percent. A reading from that window would have been worse than none.
## A correction that moves the number slightly

The independent egress review found that deferring `window-state` broke the save half of a resized
window in `crust dev`, because it is the only caller of `setFrameMemory` and `app.run` reads the
frame memory after the mount. That plugin is eager again, which restores the behaviour and puts a
little launch cost back.

So the 14.0 ms above was measured on a tree where `window-state` was still deferred. The direction is
a millisecond or less in the wrong one, and the figure needs one matched-span run on the corrected
tree to be quoted with confidence. Recorded here rather than adjusted by guesswork.

## The chain, and how far it is actually verified

Three branches carry the work and they form one chain: `perf/lazy-plugins` at `90e3f749`, then
`perf/boot-modules` at `35055cd0`, then `perf/wall-path` at `f638d8d3` with the matched-span
instrument on top.

Verified on the merged chain, each one run here and not reported second hand:

```
bun check              clean over 1,834 files
check:lines            PASS
perf tests             130 pass
window and bridge      97 pass, 295 expectations
runtime and seams      115 pass, 521 expectations
verify:package         PASS, 47 checks, tarball 1.08 MiB, native compiled
```

Not run, and this is why it is not landed: the full suite, the e2e suite and the startup budget.
The e2e suite is the one that catches a page which cannot reach a plugin, and it is the only test
that would have caught the frame-memory regression the egress review found by reading. GitHub
Actions has scheduled no pull_request run for any of these branches since the interceptor fix, so
the gate that authorises a landing has not existed tonight.

Landing three product branches on unit tests alone, to claim a number that still reads four
milliseconds above target, is the trade this record declines.

## The confirmation did not confirm

The five-round matched-span run fired at load 2.60, with the five-minute average still at 14.87
and the fifteen-minute at 25.06 because the machine was draining a large build.

```
appOverheadP50 25.51   appAfterSnapshotOverheadP50 31.00   p95 42
bareP50 384.30         appP50 417.79
segments: -19.01  +1.99  -12.93  +53.77
```

That is 17 ms away from the 14.0 measured at load 5.81 on the same instrument, in the same week, on
the same tree modulo one eager plugin. Two runs of one instrument disagreeing by 17 ms is a larger
spread than every effect measured tonight combined, and it is the plainest statement of why this
objective cannot be settled on this host.

Neither figure is withdrawn: 14.0 was taken while the machine was quiet enough for its own gate
comparison, and 31.0 was taken while the five-minute average still read 14.87. What they establish
together is that the instrument needs a host with a settled load, not a low one-minute number on a
machine that was busy four minutes ago.

## The first gate-valid matched-span reading, and what it does to the answer

Fired on two consecutive one-minute readings under 2.0, 1.50 then 1.59, with the ceiling at 2 so the
budget own gate accepted it.

```
bareP50 396.80        appP50 419.67
appOverheadP50 20.10  appAfterSnapshotOverheadP50 25.00   p95 46
segments: -13.66  +9.09  -3.22  +31.19
```

That is the first matched-span figure this objective has had which satisfies the gate as written, and
it is 25.0 ms, not 14.0.

Four matched-span readings now exist on the same instrument: 14.0 at load 5.81, 25.0 at load 1.50
(gate-valid), 31.0 at load 2.60, and 20.1 total in this last run. The floor median moved from 301 to
397 ms across them, so the host itself slowed as the night went on, and crust CPU-bound work scales
with that while WebKit waits do not.

Conclusion, revised downwards for the objective rather than in its favour: crust launch overhead is
between 14 and 31 ms depending on host state, it has never read under 10 ms on any instrument, and
the 14.0 in the verdict doc should be read as the best cool-window figure rather than the answer.

## Landed

The chain merged as #254 at `423f5ba8`, with the macOS gate, ubuntu, windows, package and the
startup budget all green on the merged tree, and again on main own push run after the merge.

Two product defects were caught by that gate and by nothing else all night: a plugin namespace
declared `shortcuts` while `createShortcutsPlugin` builds `shortcut`, so `shortcut.register` would
have failed on a shipped app, and a baseline copier whose hand-kept import table broke when a module
was split out of it. Eight rounds of local verification missed both.
