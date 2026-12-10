# Startup audit: process start to first window

Static read of `origin/main` at `173da9b`. No app was launched for this audit. Millisecond figures are either quoted from the existing measured decomposition (`docs/reviews/perf/10-startup.md`: 16 contaminated runs at load 3.12 to 6.97, p50 635 ms launch, 568 ms bare-AppKit floor) or taken from a code comment that records a measurement. Everything inferred from code alone is marked **speculative**.

The existing table splits a launch as: prelude 15 ms, module graph and CLI parse 1 ms, `platform.start()` 82 ms, bridge bind 0 ms, window and WKWebView create 318 ms, navigation to first page script 192 ms. Window create and navigation are overwhelmingly AppKit/WebKit floor. `platform.start()`'s 82 ms is where the crust-side native setup sits, and most rows below fall inside it.

## Launch order today

1. `src/runtime.ts:44` crash-guard marker check, `:45` signal handlers.
2. `src/runtime.ts:46-49` config loaded from disk (dev) or validated from the embedded literal (built app).
3. `src/runtime.ts:59-63` logger configured (paths and state only, no file opened).
4. `src/runtime.ts:67` single-instance lock claimed.
5. `src/runtime.ts:77-82` darwin platform constructed (no AppKit yet).
6. `src/runtime.ts:83-86` native plugin set built: crash guard spawned, crash handlers compiled and armed, about 40 plugin definitions created.
7. `src/runtime.ts:88-89` frontend root stat and `index.html` read, `:162-166` backend entry resolved.
8. `src/runtime.ts:168-181` the user's backend entry is imported.
9. `app.run()` (`src/app.ts:137-176`): bridge binds first (`app.ts:144-146`), then `platform.start()` (`app.ts:151`), deep link install (`:153`), then `openWindows` (`:154`).
10. `src/platform/darwin/window-create.ts:45-195` builds the NSWindow and WKWebView and loads the URL at `:178`.

## What loads eagerly and what does not

- `src/runtime.ts` top-level side effects are only the `import.meta.main` gate at `:191`. All work is inside `startApp`. But its static imports pull `@/plugins` (`runtime.ts:13`), which is the whole plugin barrel (`plugins/index.ts:12-15`), so every `await import("@/plugins")` later is already satisfied and no plugin module is actually lazy.
- `src/app.ts` top-level side effect is the singleton `app` at `:192`. Its imports pull the config module, the bridge error type, the window frame memory and the app watches, all cheap module evaluation.
- Genuinely lazy: the darwin platform graph is imported at `src/app-loop.ts:84` during `startApp`, not at boot; pty only when configured (`runtime-feature-plugins.ts:39-45`); keychain, theme, dock, power, accessibility, opener, locale, shortcuts, downloads, store, database and stronghold compile or open nothing at construction, their native unit or file opens on the first command.

## Config

- Dev: `src/config/load.ts:40` stats `crust.config.ts` then `crust.json` in order (`findConfig`, `:55-61`), stats the winner again at `:47`, and for a `.ts` config stats once more (`:88`) and dynamically imports it (`:90`), so Bun transpiles and executes the config module. Then `validateConfig` runs 17 area validators in memory (`src/config/schema.ts:50-84`).
- Built app: no disk read at all. The wrapper embeds the config module and `runtime.ts:46-49` calls `validateConfig` on the literal.
- Nothing in the config path is synchronous at runtime; `loadConfig` is async, the config import is the only real work.

## Shim loading

- Candidates (`src/platform/darwin/shim-loader.ts:40-49`): `<dir of executable>/../Frameworks/libcrust-shim-<platform>-<arch>.dylib` first, then `<cwd>/dist/native/<same name>`. A built `.app` gets the first (packaged at `Contents/Frameworks`, `src/packaging/app.ts:122`).
- First existing candidate wins and is `dlopen`ed (`shim-loader.ts:92-114`, `shim-ffi.ts:41-50`). A file that exists but fails to open is a hard error naming it; only total absence reaches TinyCC (`shim-ffi.ts:16-38`).
- Cache miss means `cc()` compiles the shipped C (`shim-ffi.ts:23`) after `materialiseNativeSource` verifies or writes the hashed source under `~/.cache/crust/native` (`src/native-source.ts:74-107`). On a cache hit it still `mkdirSync`, `lstatSync` and reads the whole source back to compare (`native-source.ts:79-93`).
- Built app: `dlopen` only, no compile.
- `crust dev`: `process.cwd()` is the app project, not the crust package, so the `dist/native` fallback almost never resolves and the shim is TinyCC-compiled on every dev launch. The one measured figure for the main shim is 17.2 ms cold, about 1.3 ms warm (`10-startup.md:63-64`).

## Plugins before the first window

About 40 definitions register in a darwin launch: 6 core (`plugins/core.ts:37-44`), the window plugin, roughly 30 from the darwin arm (`runtime-plugins.ts:150-199`), single-instance, and the `app` namespace. Those that touch the filesystem or spawn before the first window:

- Crash guard: spawns a process and does sync file work (`runtime-crash-guard.ts:118-127`), plus `execFileSync("ps")` at `:123`.
- Single-instance: `mkdirSync` plus `writeFileSync` of the lock (`single-instance-lock.ts:162,166`).
- Window-state: reads `window-state.json` in `openWindows` when a dev frame directory exists (`app-windows.ts:62`, `window-persist.ts:63,94-102`).
- Sidecar: reads its manifest at construction (`sidecar.ts:28`, `sidecar-locate.ts:20-32`), and the module-level `sidecarPlugin` at `:39` does it at import.
- Updater, when configured: fire-and-forget temp sweep (`updater.ts:68`).
- Crash handlers: compile the crash C unit (`crash.ts:118`).
- Logger: the first record does `mkdir`, `stat`, `appendFile` asynchronously (`logging/sink.ts:83-86`); nothing is opened at startup (`sink.ts:67-88`).

## Bridge

`startBridge` (`src/bridge/server.ts:37-101`) runs at the first `app.run()`, before `platform.start()`. It builds the handler map, compiles the capability table, creates the events hub, the document token ledger, the window create policy and the request limiter, then `Bun.serve` on loopback (`:95`). Measured: bridge bind 0 ms, ephemeral bind 0.11 ms (`server.ts:2` and `10-startup.md:41`). The document response and CSP nonce are built later, on the navigation request.

## Extensions

- Not discovered in a built app. The wrapper imports each embedded extension at startup (`src/cli/build/wrapper.ts:50-64`, `extensions/entry-source.ts:36-44`).
- `crust dev` scans `<project>/extensions` once in the supervisor (`src/cli/dev.ts:110`): `readdir` then `stat` and a dynamic import per `.ts` file (`extensions/load.ts:98-149`). The runtime child then imports the same files again through its generated entry (`src/cli/dev/spawn.ts:73-90`).
- With no extensions directory the scan is one failing `readdir` in the supervisor and nothing in the app process.

## Single-file and wrapped paths

- Single file, dev: `src/cli/dev/single.ts:21` bundles the page with `buildPage` before spawning, then the child runs `startApp` with a literal config and `entryModule` (`single-runner.ts:14-36`). The app process pays the same runtime startup as any app, with no config disk read.
- Single file, built: `src/cli/build/wrapper.ts:91-118` imports the app singleton, assets, runtime and single commands, registers two commands, then `startApp`. Same runtime path.
- `crust wrap`: scaffold-time only (`src/cli/wrap.ts:52`). It fetches the page once with a 4 s timeout (`wrap-page.ts:141`) and, with `--offline`, fetches every same-origin asset (`wrap-bundle.ts:50-188`). None of that runs when the wrapped app launches: online it is a normal app whose window loads a remote URL, offline it is a normal app served from the embedded asset table.

## Ranked cuts

Ordered by estimated milliseconds saved. The cc() rows carry the widest band: the code comments say 3 to 30 ms per unit and only the main shim was measured, so the ranking between them is provisional until the measuring lane splits them.

| cost | file:line | what it does | why it is on the startup path | cheapest cut | risk |
|---|---|---|---|---|---|
| ~10 ms, speculative (one synchronous fork+exec) | `src/runtime-crash-guard.ts:123` | `processStartTime(pid)` shells out to `ps -p <pid> -o lstart=` via `execFileSync` (`runtime-crash-guard-watch.ts:46`) to fingerprint this process | every darwin launch calls `startCrashPart` before the window (`runtime-plugins.ts:143-148`) | read the start time without a subprocess (sysctl KERN_PROC_PID), or drop `since` since the token file already separates a clean exit from a crash | low: `since` only guards pid reuse, and the token still covers clean versus crash |
| ~10 ms, speculative (one process spawn plus 4 sync fs ops) | `src/runtime-crash-guard.ts:118-127` | `mkdirSync`, record `rmSync`, token `writeFileSync` (`runtime-crash-guard-token.ts:24`), then `Bun.spawn` of the app executable as guard | same call, before platform start | spawn the guard after the first window is ordered front, or only when crash reporting is configured | medium: a crash between launch and first window goes unrecorded |
| ~6 to 60 ms, speculative for two units (3 to 30 ms per cc() by comment; shim measured 17.2 cold / 1.3 warm) | `src/runtime-plugins.ts:182-183`, `src/platform/darwin/navigation.ts:100`, `src/platform/darwin/find.ts:142` | constructing the navigation and find adapters evaluates `navigationUnit().symbols` and `findUnit().symbols`, each a TinyCC compile | both plugins register before the first window on darwin | take a thunk like clipboard already does (`clipboard.ts:88`), compiling on first command | low: commands are the only readers |
| ~6 to 60 ms, speculative for two units | `src/window-create.ts:100`, `src/webview-configuration.ts:32` | media-capture install compiles `media_capture.c`; priming `crust-net` compiles the network unit (`network-registration.ts:96`) | both run while the first window is built, before the URL load | ship these units in the prebuilt dylib instead of compiling per launch | medium: they must exist before the webview loads, so only a shared artefact helps |
| ~6 to 60 ms, speculative for two units | `src/app-loop.ts:111`, `src/runtime-crash-start.ts:59` | `installDeepLinkHandler` compiles the deep-link unit through its default argument (`deep-link.ts:118`); arming crash handlers compiles the crash unit (`crash.ts:118`) | both run inside `app.run()` before `openWindows` | gate deep link on `build.urlScheme` actually being set, and compile the crash unit on first use or ship it | medium: launch-URL handling and early crash capture move later |
| ~3 to 30 ms, speculative | `src/runtime-plugins.ts:156` | `createTrayPlugin(statusBar.createStatusBar())` compiles the status-bar C unit (`status-bar-ffi.ts:48`) and creates a live `NSStatusItem` | tray is a core plugin on every launch | build the status item on the first `tray` command | low: create/destroy already exists (`status-bar-item.ts:57-164`), a failure moves to first use |
| ~3 to 30 ms, speculative | `src/platform/darwin/appkit.ts:36-40` | installing the main menu compiles the menu C unit (`menu-ffi.ts:71`) to record the default bar | every launch, inside `platform.start()` | fold the menu unit into the prebuilt shim dylib, or build the default menu with main-shim sends | medium: the menu carries Cmd-Q, Cmd-C, Cmd-V |
| 1.3 to 17.2 ms, measured for the main shim | `src/platform/darwin/index.ts:153-159` | `shim()` resolves a dylib or compiles; candidates are Frameworks then `<cwd>/dist/native` (`shim-loader.ts:40-49`) | the first window always needs the shim | cache the compiled dylib per source hash under `~/.cache/crust/native` and dlopen it next launch (dev never finds the cwd candidate) | low: the hash already names invalidation |
| ~1 to 3 ms per extension, speculative | `src/cli/dev.ts:110`, `src/extensions/entry-source.ts:38` | dev imports every extension in the supervisor to validate, the child imports them again; a built app imports each once (`cli/build/wrapper.ts:50-64`) | extensions are backend code loaded before `startApp` | pass the resolved file list and let the child report errors | low: dev error text moves to the child |
| 1 ms, measured (module graph plus CLI parse) | `src/runtime.ts:13` | `import { PluginRegistry } from "@/plugins"` loads the whole barrel (`plugins/index.ts:12-15`), 262 non-test modules under `src/plugins` | every runtime process | import `@/plugins/registry` directly in hot-path files | very low |
| sub-ms, speculative (one small file read) | `src/app-windows.ts:62` | `memory.restorable()` reads `window-state.json` before the create loop | dev only, inside `openWindows` | read it after the first window is ordered front, or in parallel with `platform.start()` | low: the frame applies a moment later |
| sub-ms, one sync manifest read | `src/plugins/sidecar.ts:28` | `declaredSidecars` reads the sidecar manifest from two candidate paths at construction (`sidecar-locate.ts:20-32`); the module-level `sidecarPlugin` does it at import | every launch, even with no sidecars | read it on the first sidecar command | low |
| one async tmpdir sweep, only when `updater` is configured | `src/plugins/updater.ts:68` | fire-and-forget `sweepTempDirs()` scans and removes stale updater dirs | plugin construction, before the window | run it after `ready` | low |

## Checked and not worth cutting

- Bridge bind: 0 ms measured; the port is stable by design and the retry loop only runs on a conflict (`runtime.ts:104-129`).
- Logger: opens nothing at startup; only the first record does async file work.
- Config in a built app: no disk read; validation is in-memory over the embedded literal.
- Preflight (`appkit.ts:10-17`, about 90 selector lookups from `preflight.ts:160-177`): sub-ms speculative, and it is the safety net that turns an Obj-C abort into a named error.
- Single-instance lock: 2 sync fs calls, and it is the guard that stops a second copy.
- Keychain, theme, dock, power, accessibility, opener, locale, shortcuts, downloads, store, database, stronghold: nothing compiled or opened at construction.

## The one change

Defer the crash guard: spawn it after the first window is ordered front, and read this process's start time natively instead of through `ps`. It is the only subprocess on the pre-window path, it is synchronous, and the guard's own identity check repeats `ps` every 100 ms for the app's whole life (`runtime-crash-guard-watch.ts:88-105`), so the same fix removes a steady-state cost too.

Smallest verifiable experiment: time `execFileSync("ps", ["-p", String(process.pid), "-o", "lstart="])` alone in a one-liner (pure probe, no app), then run the existing startup harness once with an env flag that skips `startCrashPart` and compare the `platform.start()` row. Two runs settle it, and the flag is the same one a real deferral would use.
