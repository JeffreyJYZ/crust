# Boot modules: what is evaluated before an app's first line

Objective: cut the modules crust evaluates before an app's first line, with no behaviour a page or API user can see. The module count is the metric. No app-arm CPU pair is claimed here: the host held a one-minute load of 2.34 against the gate's 2.0, and an A/B pair would need two trees and ten rounds of GUI launches to report a delta below the instrument's own documented spread. What is reported instead is each import's subtree evaluation cost in source mode, which ranks the work but is not an app-arm figure.

## Counts

The command is `bun scripts/perf/startup-module-count.ts`, run from the repo root.

| entry | before (fef7909c) | after |
| --- | ---: | ---: |
| shipped fixture `scripts/perf/fixtures/startup-app/main.ts` (default) | 94 | 89 |
| `--entry src/index.ts` | 76 | 71 |
| `--entry src/runtime.ts` | 219 | 208 |

The first two are the brief's numbers. The third moves because `runtime.ts` shares the guard and window-store subtrees; its absolute value overcounts, because the counter's regex cannot see a `type` inside a named import (`runtime.ts` has one: `import { type DarwinPlatform } from "@/platform/darwin"`), so it charges the 90-module darwin barrel to the runtime.

The union a compiled app actually evaluates before the entry's first line, counted with Bun's own `scanImports` over `src/runtime.ts` and the fixture entry together (static imports only): **151 before, 140 after**. That is the honest app-boot figure; the counter above is a load-insensitive proxy for it.

An "off" module is also proven at the transpiler, not by reading the code: `Bun.Transpiler.scanImports` on `src/config/types.ts` returns no imports and its transformed output contains no `export *`, so the `export type *` that replaced the re-export is erased.

## Ten most expensive imports on the boot path

Each row is one cold process importing that one module, median of 5, minus a zero-dependency module's 0.81 ms so the loader's own warmup is not counted as crust's. Source mode, so a compiled app pays bytecode decode instead of transpile; the ordering is what this measures, not a millisecond figure for a shipped launch. "Pulls" is how many crust modules the import brings with it.

| # | import | cost | pulls | pulled in by |
| ---: | --- | ---: | ---: | --- |
| 1 | `src/runtime.ts` | 8.05 ms | 208 | the generated wrapper, dynamically |
| 2 | `src/index.ts` | 4.50 ms | 71 | the app's own entry |
| 3 | `src/app.ts` | 4.36 ms | 33 | `src/index.ts` |
| 4 | `src/bridge/server.ts` | 4.28 ms | 38 | `runtime.ts`, because `startBridge` is a sync factory |
| 5 | `src/bridge/server/handler.ts` | 4.10 ms | 15 | `bridge/server.ts` |
| 6 | `src/runtime-crash-guard.ts` | 3.81 ms | 6 | `runtime.ts` and the wrapper's only static import |
| 7 | `src/config/load.ts` | 3.64 ms | 25 | `src/index.ts` and `app.ts` |
| 8 | `src/runtime-crash-guard-watch.ts` | 3.51 ms | 4 | `runtime-crash-guard.ts` |
| 9 | `src/runtime-crash-guard-token.ts` | 3.19 ms | `node:crypto`, `node:fs` | `plugins/child-env.ts`, for the variable name alone |
| 10 | `src/config/schema.ts` | 2.33 ms | 25 | `src/index.ts` and `config/load.ts` |

Rows 6 to 9 are one subtree, not four costs: the watcher imports the store, the start-time reader and the token, so those builtins are paid once by whichever of them loads first. That is why the token module, six lines of file work, measures 3.19 ms: it is the first module in that subtree to ask for `node:crypto`.

That figure overstates what a boot saves, and this is the trap in the whole measurement: almost all of a subtree's source-mode cost is the node builtin it loads first, and the other boot modules load the same ones anyway. The single-instance lock imports `node:crypto`, the sidecar locator imports `node:fs`, the dev handshake imports `node:os`, the config loader and the log sink import `node:fs/promises`, and the darwin platform imports `bun:ffi` before the entry. So the removed subtrees give back their module records and their small bodies, not the builtin initialisation.

The same shape appears in the window store: `src/plugins/window-persist-store.ts` 2.14 ms and `src/plugins/store-file.ts` 2.14 ms for `node:fs/promises` and `node:os`, against `src/logging/rotate.ts` 1.06 ms for the same builtin. The bridge's own modules are individually cheap (handler 0.11 ms of own body); they rank by subtree size, not by their code.

## What was removed

Nothing here changes an export, a signature or a call's result.

- **The crash guard's launch marker is its own module.** `src/runtime-crash-guard-mark.ts` holds the four variable names, `GuardTarget`, `guardTarget` and `runCrashGuardIfMarked`; the watcher, the crash store, the start-time reader and the token file are imported inside `runCrashGuardIfMarked` only after the marker answers true. The marker check reads only the environment, so a normal launch and a guard launch behave exactly as before, and a guard launch pays one dynamic import before it starts polling. The generated wrapper and `startApp` now import the mark module, so a compiled app's only static import is still the guard check and is six module records lighter. `runtime-crash-guard.ts` keeps its whole public surface by re-export, so the lazy darwin plugin and every test import path are unchanged.
- **The window state store left the boot graph.** `readFrame` and `WindowFrame` moved to `window-frame.ts`, where the rest of the frame rules live and where they cost nothing new. `window-frame-memory.ts` imports `readState`, `withStateLock` and `writeState` inside the two async methods that use them, and `app-loop.ts` imports `defaultStateRoot` inside the Windows branch that is its only caller. A comment already said nothing in the frame memory runs in a built app; now its disk half is not evaluated there either.
- **Two type-only modules stopped being evaluated.** `config/types.ts` and `config/types-testing.ts` emit nothing at runtime; `export * from` turned both into module records for a re-export with no value. They are now `export type *`, which Bun erases.

Eleven modules left the app-boot union and one mark module entered it, for a net ten. The entry graph falls by five because the mark module is reachable from it. The work these modules do at load is small; what the change buys is that a shipped launch no longer creates their records or evaluates their bodies, which is what the count was asked to cut.

## What was left, and why

- **The bridge (38 modules, 4.28 ms).** Needed by `run()`, and `startBridge` is synchronous by contract; deferring it would make `App.deferBridge` and the build option async, which an API user can see.
- **The config validators (16 modules).** `validateConfig` runs before the entry in both launch paths, so they execute whatever the module graph looks like; the only cut is merging them into fewer files, a 16-file code move below the instrument's floor. Not done.
- **`logging/records-page.ts`.** Its re-export in `logging/records.ts` puts it in the entry graph, but the runtime reaches it through `bridge/server/page-log.ts` anyway, so removing the re-export would lower the proxy count without removing a module from the app boot. Left alone.
- **`platform/darwin/occlusion.ts` and `hold-registry.ts`.** Reached from `app-quit.ts` for `releaseAll()`, which only runs on quit. Two modules, well under a millisecond, and deferring them changes the quit chain's ordering for nothing.

## Gate

- `bun check`: `No type errors in 1,826 files`, exit 0.
- `bun run check:lines`: `PASS no file exceeds 200 lines under src, scripts, examples, site, templates`, exit 0.
- `bun test scripts/perf/startup-structural-checks.test.ts src/cli/build/wrapper.test.ts src/cli/build/wrapper-guard.test.ts src/cli/build/wrapper-single.test.ts src/cli/build/wrapper-extensions.test.ts src/app-loop-platform.test.ts src/app-loop-space.test.ts`: 30 pass, 0 fail.
- `bun test src/plugins/window-frame.test.ts src/plugins/window-frame-memory.test.ts src/plugins/window-persist.test.ts src/plugins/window-persist-all.test.ts src/plugins/window-persist-concurrency.test.ts src/plugins/window-persist-gone-monitor.test.ts src/plugins/child-env.test.ts src/plugins/child-env-passthrough.test.ts`: 40 pass, 0 fail.
- `bun test src/runtime-crash-guard-identity.test.ts src/runtime-crash-guard-launch.test.ts src/runtime-crash-guard-record.test.ts src/runtime-crash-guard-start.test.ts src/runtime-crash-guard.test.ts src/runtime-crash-start-arm.test.ts src/runtime-crash-start.test.ts src/runtime-crash-store.test.ts src/runtime-crash-write-guard.test.ts`: 35 pass, 0 fail.
- `bun test src/runtime-host.test.ts src/runtime-plugins.test.ts src/runtime-plugins-env.test.ts src/runtime-plugins-mount.test.ts src/runtime-non-darwin.test.ts src/runtime-deep-link-wiring.test.ts src/runtime-extensions.test.ts src/runtime-sidecar-env.test.ts`: 28 pass, 0 fail.
- `bun test src/runtime-adapters-notify.test.ts src/runtime-adapters-other.test.ts src/runtime-bind-error.test.ts src/runtime-dialog.test.ts src/runtime-feature-plugins.test.ts src/runtime-plugins-fs-scope.test.ts src/runtime-plugins-fs-scope-per-app.test.ts src/runtime-plugins-i18n-scope.test.ts src/runtime-plugins-vault.test.ts`: 40 pass, 0 fail.
- `bun test src/runtime-plugins-linux.test.ts src/runtime-plugins-windows.test.ts`: 13 pass, 0 fail.

Runtime edge checks: `runCrashGuardIfMarked({})` answers `false`; `guardTarget({}, ["--guard","--pid","123","--root","/tmp/x"])` answers `{"pid":123,"root":"/tmp/x"}`; `bun src/runtime-crash-guard.ts` with no marker exits 2.

A quiet host would settle the magnitude: the same count is already load-insensitive, and the app arm on a machine under the 2.0 gate is the only way to turn these subtrees into a millisecond figure.
