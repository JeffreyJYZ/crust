# Startup baseline on main, crust overhead over bare AppKit

Measured 2026-12-08 on `origin/main` (`a17e23a`) in the worktree
`~/dev/worktrees/crust/startup-baseline`, branch `perf/startup-baseline`, with the existing harnesses
`scripts/perf/startup.ts` and `scripts/perf/startup-bare.ts`.

**Verdict: bare AppKit plus a stock WKWebView reaches first frame at 315.6 ms p50; crust reaches it at
367.5 ms p50. Crust's own addition is 51.8 ms p50 (paired runs, range 45.4 to 62.3).** The largest
single cost inside crust's launch is the wait for the first document navigation (132 ms), then window
and webview creation (113 ms), then `platform.start()` (65 ms, of which 23 ms is the TinyCC shim
compile). Config read is 3 ms, the plugin import is 10 ms, plugin registration and bridge bind are
under 1 ms.

## Method

- One process launch per sample, labels under `docs/reviews/perf/startup/` as `baseline-*` and
  `probe-*`. Five interleaved rounds of bare then crust for the main pair, three rounds per
  breakdown arm.
- Every run went through `probe-run -c 'timeout 20 bun ...'`. The windows are off screen at
  -4000,-4000 and the app is never activated: `testing.activation: "none"`, `activate: false`,
  `activationPolicy` accessory for the bare arm, and `orderFront:` only, never
  `orderFrontRegardless:`. No OS screenshot, no synthesized input, no cursor movement.
- The existing harness orders the crust window with `orderFrontRegardless` and places it at 120,120,
  so a temporary probe patch was applied for these runs and reverted afterwards (see
  "Temporary instrumentation").
- Conditions were read at both ends with `scripts/perf/conditions.ts`. **Every run was contaminated**
  (one-minute load 6.90 to 9.80, limit 2.0); the machine never dropped below the limit during this
  session. The load of each run is in its sample JSON, and the baseline rounds are listed below.
- Outliers are kept. p95 with n=5 is the maximum, and with n=3 it says nothing, so the arm figures
  below are p50.

## The numbers

| What | n | p50 | p95 | Load |
|---|---:|---:|---:|---|
| bare AppKit to first frame | 5 | **315.6 ms** | 341.5 ms | 9.34 to 9.80 |
| crust to first frame | 5 | **367.5 ms** | 391.5 ms | 9.34 to 9.80 |
| difference (crust minus bare) | 5 | **51.8 ms** | | 9.34 to 9.80 |

Paired differences, interleaved: 50.0, 45.4, 51.8, 62.3, 52.4 ms.

| Round | bare ms | crust ms | load |
|---:|---:|---:|---:|
| 1 | 341.5 | 391.5 | 9.80 |
| 2 | 314.2 | 359.6 | 9.80 |
| 3 | 315.6 | 367.5 | 9.80 |
| 4 | 323.0 | 385.3 | 9.34 |
| 5 | 314.4 | 366.7 | 9.34 |

## Where crust's time goes

Stage rows on the crust arm, p50, with the bare arm's equivalent beside them. Rows are stage costs,
not additive with the 51.8 ms difference, because bare pays the same WebKit floor for most of them.

| Stage | crust | bare | Source |
|---|---:|---:|---|
| prelude, process start to first line | 16.6 | 9.2 | harness |
| conditions snapshot | 15.0 | 17.0 | harness, subprocesses |
| native unit compile for the harness | 11.0 | 12.0 | harness |
| `platform.start()` (AppKit, shim, preflight) | 65.0 | n/a | source |
| bridge bind | 0.0 | 1.0 | source |
| window plus WKWebView create | 113.0 | 102.0 | source |
| first navigation to first page script | 132.0 | 23.0 issue | source |
| document complete | 0.0 | | page |
| first rAF | 15.0 | 152.0 | WebKit |

The bare arm's document is inline HTML and its `firstRaf` row absorbs the WebKit wait, so compare the
navigation plus rAF pair: crust 147 ms against bare 175 ms. Crust is not slower there; the split
between the rows differs.

### The requested breakdown, each measured

| Piece | ms p50 | How it was measured |
|---|---:|---|
| config read | 3.0 | `loadConfig` on `examples/hello/crust.config.ts`: stat, dynamic import, schema validation. Range 3 to 8. |
| shim load, TinyCC compile | 23.0 | `shim()` before `platform.start()`; `shimOrigin().durationMs` 23.4 agrees. |
| shim load, prebuilt dylib | 5.0 | same arm with `dist/native/libcrust-shim-darwin-arm64.dylib` built: `dlopen` path, origin `dist`. |
| plugin mount, import | 10.0 | dynamic import of `src/plugins/index.ts`. |
| plugin mount, register | 0.0 | `coreRegistry()` over the core plugin set. |
| bridge start | 0.0 | existing `bridge bind` row, `platformStarted` to `bridgeReady`. |
| window and webview creation | 113.0 | existing `window + WKWebView create` row. |
| first navigation | 132.0 | existing `windowCreated` to `navAt`. |

The prebuilt shim saves about 18 ms over TinyCC. The plugin import is 10 ms and its registration is
under the clock's resolution. Config read is 3 ms and only exists on the real app path, which this
scaffold does not take; it was measured with a temporary arm rather than inferred.

## Three largest costs

1. **132 ms: first navigation**, `src/platform/darwin/window-create.ts:178` issues
   `shim_webview_load`, and `src/bridge/server/handler.ts:85` answers the document through
   `documentResponse` in `src/bridge/server/assets.ts:141`. Most of the row is WebKit starting its
   render process and parsing the document, which bare pays too.
2. **113 ms: window plus WKWebView creation**, `src/platform/darwin/window-create.ts:63`
   (`shim_window_new`) and `src/platform/darwin/window-create.ts:84` (`shim_webview_new`), plus the
   content-world bridge and `loadRequest` in the same synchronous pass.
3. **65 ms: `platform.start()`**, `src/platform/darwin/platform.ts:59`, which contains the 23 ms
   TinyCC compile from `src/platform/darwin/shim-ffi.ts:16` and the AppKit bring-up.

Config read (`src/config/load.ts:38`), plugin mount (`src/plugins/core.ts:66`) and bridge bind
(`src/bridge/server.ts`) are each below 11 ms on this path.

## Temporary instrumentation

All of it was reverted before the commit; the pushed tree is `origin/main` plus this report and the
sample JSONs.

- `scripts/perf/startup.ts`: marks `shimReady`, `configDone`, `pluginsImported`, `pluginsMounted`, the
  `shim` origin record, and the `--shim-first`, `--config`, `--plugins` flags. Existing marks
  (`firstLine`, `cliParsed`, `conditionsDone`, `nativeReady`, `platformStarted`, `bridgeReady`,
  `windowCreated`, `navAt`, `readyAt`, `firstRafAt`) are unchanged and were used as they are.
- `src/platform/darwin/window-order.ts` and `src/platform/darwin/window-create.ts`: an env-gated
  off screen origin (-4000,-4000) and `orderFront:` instead of `orderFrontRegardless:`. One Objective-C
  send either way, so the cost is unchanged.
- `scripts/perf/startup-bare.c`: the same off screen origin; `orderFront:` kept, because removing it
  altogether left the page unpainted after 10 s in the first smoke run.

## Reproduce

```
cd ~/dev/worktrees/crust/startup-baseline
for i in 1 2 3 4 5; do
  probe-run -c "timeout 20 bun scripts/perf/startup-bare.ts measure --arm bare-inline --label baseline-bare-$i"
  CRUST_PROBE_OFFSCREEN=1 probe-run -c "timeout 20 bun scripts/perf/startup.ts measure --label baseline-crust-$i"
done
```

The breakdown arms used the temporary flags described above and are not reproducible from the pushed
tree; their raw samples are committed beside this report.
