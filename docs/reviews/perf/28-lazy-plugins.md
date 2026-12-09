# Lazy native plugins (branch `perf/lazy-plugins`)

Scope: whether the plugin sets `src/runtime-plugins.ts` built before the window opens cost launch
CPU, and what a plugin an app never uses should cost. One instrument, the startup CPU attribution
pair, run on this branch and on `origin/main` in two trees with the same `node_modules` shape.

## What was unconditional, and what each set costs

The runtime built four sets on every darwin launch, before the window existed:

- the core set (`fs`, `dialog`, `notification`, `tray`, `autostart`, `logging`), with `dialog`,
  `tray` and `notification` rebuilt on their native adapters;
- the feature set, `preview` and `browser` on every launch and `pty` only when the config has a
  section;
- the data set, `store`, `database` and `stronghold`;
- the native set, twenty darwin namespaces plus `shell`, `sidecar` and `keychain`.

Per-set cost, measured on `origin/main` in a child process per set, nine rounds, median, load 3.13.
Each child starts from a bare process, so the rows overlap and are not additive; a set that imports
the `@/plugins` barrel pays for the barrel.

| set | wall | CPU |
| --- | --- | --- |
| core, six plugins | 4.43 ms | 8.06 ms |
| feature, preview plus browser | 9.79 ms | 22.86 ms |
| data, store, database, stronghold | 12.64 ms | 30.62 ms |
| shell, sidecar, keychain | 13.96 ms | 31.73 ms |
| darwin factories, eighteen | 13.00 ms | 20.00 ms |
| whole non-darwin arm, for scale | 23.66 ms | 53.91 ms |

Source-mode numbers: they include TypeScript module evaluation, which a compiled app pays as
bytecode. The app-arm measurement below is the authority; these say which set is expensive, not what
a shipped launch pays. CPU above wall is JIT and parallel module evaluation in one process.

The darwin barrel is the trap behind several rows: one `import("@/platform/darwin")` re-exports every
native module, so the eager path pulled the whole set. Measured alone in source mode, the index cost
8 to 11 ms wall and 17 to 24 ms CPU, against 4.1 ms wall and 8.6 ms CPU for `window-adapter` alone.

## Are command names needed before the build

No. `selectedPlugins` matches on `config.plugins`, and a capability grant names `plugin:command`;
both read a literal plugin name, never the command map. Nothing on the launch path enumerates
commands: the bridge resolves one `plugin.command` key per invoke, and the two loops that did
enumerate them (`mountNativePlugins`, the `app.setPluginSink` path) now skip a deferred plugin and
let the registry answer.

So lazy-on-first-invoke is the shape, and it moves a plugin build failure from launch to the first
call. That is a behaviour change and is called out here: a native unit that fails to compile is
reported by the call that needs it (`handler-error` naming the plugin, in the app log as a failed
invoke) instead of at launch, and a namespace that would have reported a missing native half at
registration reports the same line when its definition is built.

## What is lazy now, and what stays eager

Deferred: `store`, `database`, `stronghold`, `shell`, `sidecar`, `keychain`, `updater` (when the
config has a section), `pty`, `preview`, `browser`, and every darwin namespace except `deep-link`:
`window`, `window-state`, `positioner`, `screen`, `menu`, `theme`, `dock`, `power`, `accessibility`,
`navigation`, `findinpage`, `downloads`, `network`, `clipboard`, `opener`, `os`, `shortcuts`,
`dialog`, `tray`, `notification`, `crash-reporter`, `i18n`. The window adapter is built on the first
`window.*` call and memoised for `window-state` and `positioner`.

Eager, because a launch cannot defer them: the crash handlers (armed before a fault, not after), the
`deep-link` plugin (a URL that launched the app must be captured), the webview resolver, the testing
adapter when `CRUST_TEST=1`, and the core `fs` plugin, which is the one namespace nearly every app
calls. `dialog`, `tray` and `notification` are now deferred even though they are core.

## Measured delta

Startup CPU attribution, app arm, `--runs 7`, on `origin/main` (A) and this branch (B), interleaved,
one-minute load in the row.

| run | arm | load start/end | app CPU at first frame |
| --- | --- | --- | --- |
| A | main | 3.10 / 3.24 | 178.421 ms |
| B | branch | 2.24 / 3.39 | 173.528 ms |
| A | main | 2.89 / 3.20 | 186.363 ms |
| B | branch | 3.20 / 3.23 | 177.662 ms |

Quiet-load medians: main 182.392 ms, branch 175.595 ms, delta 6.8 ms, about 3.7 percent. Adjacent
pairs give 4.9 ms and 8.7 ms. The baseline's own spread across runs at the same load is 8.0 ms
(178.4 to 186.4), so the effect sits at the edge of the instrument's run-to-run spread.

Earlier pairs, before the window adapter was moved into the deferred set: main 192.501 and 177.328,
branch 175.333 and 177.785 with 5 pairs each, and 176.287 against 177.366 with 9 pairs. Those
include one baseline outlier and read as no delta, which is why the change went further.

The honest reading: 5 to 9 ms of launch CPU removed, not the 20.1 to 23.1 ms the boot split on
`perf/boot-cpu-split` attributed to this block. That block's figure does not reproduce as app-arm CPU
here; most of it was module evaluation and construction the instrument charges elsewhere, or source
mode inflation. A CI run would settle the magnitude shape on a quieter machine.

Noise: the 2.0 load gate is unreachable from inside an agent session, so every run is above it and
each row carries its own load. `--runs` only smooths within a run; between runs at the same load the
app arm still swings about 4 percent.

## The test the split broke

`src/platform/darwin/network-wiring.test.ts` asserted the wiring by searching
`runtime-plugins-darwin.ts` for the exact call, and the split moved that call into
`runtime-plugins-darwin-set.ts`. The behaviour was intact, the search was not: `network` is built by
the set with `configuration: webviewConfiguration`, and `runtime-network.ts` also defaults that same
function, so the plugin always receives the configuration a window is built from.

The guard now installs the plugin the runtime would build and reads the answer. On macOS, materialise
the set's `network` entry, call `rules`, and expect `registered: true`, which only happens when the
adapter got a real `WKWebViewConfiguration`. A portable half pins that an explicit option overrides
the default by expecting the refusal for a zero configuration. A text search cannot see the lazy
build, so it is gone rather than pointed at another file.

## Review 34 follow-ups

Review 34 (`docs/reviews/perf/34-lazy-egress-review.md` on main) found two of mine that a user would
feel, and both are fixed here.

**The dev frame memory.** `createWindowStatePlugin` is the only caller of `setFrameMemory`, and
`app.run` reads `frameMemory()` after the mount when a dev restart quits. Deferring `window-state`
left that read undefined, so `crust dev` stopped saving a resized window. `window-state` is eager
again, in `darwinPlugins`, and nothing else about the ordering changed. That is the least surprising
of the three options: arming it where the capture happens would move the dev-directory and adapter
decision into `startApp` and pull `window-adapter` and `screen` back into the launch path; moving the
capture would let a frame land before a window exists. Keeping the plugin eager restores main's
behaviour exactly, and the restore-at-create half stays main's existing gap, which this change neither
widens nor fixes.

`src/runtime-plugins-frames.test.ts` pins it by composing `darwinPlugins`, resizing through a fake
window adapter, saving the way `app.run` does, and reading the state file. Run against the deferred
set it fails at `frameMemory()` being undefined, which is how the product broke.

**The gate before the build.** `invoke.ts` resolved the handler, which builds a deferred plugin,
before checking the grant. `enforceCapability` moved to `invoke-gate.ts` and runs first, so a refused
call builds nothing and a plugin whose build throws answers `forbidden`, not `handler-error`. One
behaviour note: under a configured capability table, a command that does not exist now reports
`forbidden` rather than `unknown-command`. That leaks less and keeps a refusal free; with the default
open table it is still `unknown-command`.

Also fixed: `HandlerTable.resolve` now uses the same `get` as every other lookup, so a deferred
command cannot be held out and answered `unknown-command` after the wait (review finding 2), and the
misleading `window` comment in the set header is gone (finding 5).

Same-class audit, for a deferred factory that arms state a launch-path reader needs: `setFrameMemory`
was the only one. `setActiveSurfaces` and `registerBrowserRelease` are armed by the browser adapter,
whose surfaces cannot exist before that plugin builds; `setPreviewOwnerResolver` is called by the
platform at start, not by a plugin; `setTestingAdapter` stays eager behind `CRUST_TEST`; the
Windows/Linux active-platform and tray setters belong to the other arm, which is not deferred. Menu
selection registers `onSelect` at build, but only a page-built menu can receive one, and building
that menu is what builds the plugin.

## Gate

- `bun check`: no type errors in 1,827 files.
- `bun run check:lines`: PASS, no file exceeds 200 lines.
- Targeted `bun test`: 97 pass, 0 fail, 295 expect calls, 19 files for the frame and bridge half
  (`window-persist`, `-all`, `-concurrency`, `-gone-monitor`, `window-frame-memory`, `window-frame`,
  `window-state`, `window-registry`, `app-lifecycle`, `app-lifecycle-quit`, `app-quit-events`,
  `app-mount`, bridge `server`, `late-handler`, `handlers`, `app-command-grants`, `concurrency`,
  `runtime-plugins-frames` and both lazy files), and 115 pass, 0 fail, 521 expect calls, 22 files for
  the runtime plugin set, the interceptor and the plugin seams. `bun run test` was not run, no e2e
  ran, and no window was opened.
