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
