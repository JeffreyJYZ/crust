# Review 34: lazy plugin egress, and the boot-module split

Read-only review of `perf/boot-modules` (`4aa4c12a`), which carries `perf/lazy-plugins` plus its own
commit, against merge base `9820710e`. The question is the one the e2e suite would have answered:
can a built app still do what a user does, plugin by plugin, through the bridge.

Short answer: yes. A page reaches every deferred plugin on its first call, with its grants, and the
`require` targets are present in a compiled binary. I found no page-to-plugin egress break. I did
find one gate failure, in `crust dev` window frame saving, and three traps worth fixing before the
next change walks into them.

Files: `src/runtime-plugins-darwin-set.ts`, `src/runtime-plugins-darwin.ts`, `src/runtime-plugins.ts`,
`src/plugins/lazy.ts`, `src/plugins/registry.ts`, `src/plugins/registry-handlers.ts`,
`src/bridge/server.ts`, `src/bridge/server/handlers.ts`, `src/bridge/server/invoke.ts`,
`src/runtime-crash-guard-mark.ts`, `src/runtime-crash-guard-watch.ts`, `src/plugins/window-frame.ts`,
`src/plugins/window-persist-store.ts`, `src/plugins/window-frame-memory.ts`, `src/app-loop.ts`,
`src/config/types.ts`, `src/config/schema.ts`, `src/cli/build/wrapper.ts`.

## Findings, ranked by what a user would lose

1. `src/runtime-plugins-darwin-set.ts:86` makes `window-state` a deferred plugin, and `createWindowStatePlugin` is the only caller of `setFrameMemory` (`src/plugins/window-persist.ts:95`), so after this change nothing arms the frame memory on darwin. `src/app.ts:150`, `:154` and `:159` each read `frameMemory()` before any build can happen (mounts run at `:152`), so `crust dev` stops saving a resized window, and `e2e:dev:size` fails its `restart remembered` check (`scripts/e2e-dev-size.ts:151`). Probed: `darwinLazyPlugins(...)` leaves `frameMemory()` undefined, `createWindowStatePlugin(...)` sets it. In main it was armed during mount, so the save half is a regression; the restore-at-create half was already reading an undefined memory in main for the same ordering reason, so the gate should cover the whole restart path, not just the save. Not a shipped-app break, because a built app has no dev root and never arms memory by design.

2. `src/bridge/server/handlers.ts:88` still reads `this.handlers` directly in `resolve`, bypassing the `lookup` that `:56` and `:60` use, so the two lookups disagree about whether a deferred command exists. Today `src/bridge/server/invoke.ts:80` calls `get` first and the conflict is invisible; the first caller that uses `resolve` alone (any future wait path) makes a lazy command wait out the deadline and answer `unknown-command` while `has` says it exists.

3. `src/bridge/server/invoke.ts:80` resolves and builds the handler before the capability gate at `:87`, so an unpermitted call builds the native half (menu unit, keychain shim, ConPTY) and a build failure reports `handler-error` where `forbidden` is the truthful answer. No new authority, since every one of these was built at launch before, but a refused caller now pays for and can trigger the build.

4. `src/runtime-plugins-darwin.ts:80` puts `dialog`, `tray` and `notification` in the drop set and `:82` removes them from `adaptedCore`, but `darwinLazyPlugins` re-adds all three unconditionally (`src/runtime-plugins-darwin-set.ts:37`, `:44`, `:51`), which is the opposite of the comment on `:79`. Inert today because `src/plugins/core.ts:36` always carries all three and `selectedPlugins` filters later, but the stated guard does not exist, and a test that passes a filtered core list now gets a namespace back.

5. `src/runtime-plugins-darwin-set.ts:8` says `window` is "built by the caller because the runtime opens windows through it", while `src/runtime-plugins-darwin.ts:92` defers it like everything else. The caller supplies the adapter factory and a name; the plugin is not built at launch. A later reconciliation that trusts the comment will make it eager again.

6. `src/runtime-plugins.ts:14` still imports `defaultStateRoot` from `window-persist-store.ts` at module scope, so the store and its `node:fs` graph stay in the mount graph; `src/app-loop.ts:66` only removes them from the darwin launch graph. No behaviour change, but the "ten fewer modules" claim rests on the launch graph alone and I could not measure modules loaded from an entry without launching.

## Checked and found correct

- **First call reaches a deferred command over the real HTTP route.** A probe against `startBridge({ handlers: registry })` with a `lazyPlugin` returned the handler's value on the very first `POST /_crust/invoke`, with no second call needed, and the build counter went 0 to 1.
- **Grants still gate a deferred plugin.** With `capabilities: [{ name: "demo", actions: ["demo:ping"] }]` and `grants: { main: ["demo"] }`, `demo.ping` answered 200 and `demo.echo` answered 403 `forbidden`, so the capability table matches the literal name before the plugin is built. `compileCapabilities` reads config only, and nothing enumerates command names at start.
- **The visible-table gap is covered by the registry fallback.** `handlerMap(registry)` lists a deferred plugin only once built (`src/plugins/registry.ts:127`), and every lookup that matters goes through `HandlerTable.get`, which consults `registry.handler` and builds on the key's own name (`src/plugins/registry.ts:74`).
- **The `require` paths resolve in a built bundle.** Bundling `src/runtime.ts` with `bun build --target=bun` rewrote every internal `require("./….ts")` into an inlined module (no `__require("./` left in the output), and `bun build --compile --trim --bytecode` produced a binary in which `createMenuPlugin`, `darwinMenuAdapter`, `createTrayPlugin`, `createStatusBar`, `createPtyPlugin`, `createBrowserPlugin`, `createPreviewPlugin`, `readCrashRecord` and `watchCrashTarget` are all present. `src/plugins/core.ts:71` already ships this exact `require` pattern for the testing plugin, so it is a proven shape, not a new one. `tsconfig.json` is in `files`, so `@/` resolution for crust's own sources survives an installed tarball.
- **The crash guard takes one branch.** `runtime-crash-guard-mark.ts` reads env then argv, returns null without a marker, and consults `CRUST_TEST` not at all, so a test launch, a launcher's child and a packaged app all take the same path; `guardTarget` moved but `runtime-crash-guard.ts:196` still parses argv the same way for the checkout guard entry. The marker cannot answer true with the watcher absent: it awaits the import first, so a missing module throws instead of falling through, and the watcher is in the compiled binary above. The generated entry imports `runtime-crash-guard-mark.ts` (`src/cli/build/wrapper.ts:36`, `:103`), which has no top-level await, so the `--bytecode` constraint still holds.
- **The window frame store still reads and restores a frame.** `readFrame` moved to `window-frame.ts:31` with no imports of its own, so no cycle, and `window-persist-store.ts:40` re-exports it for `window-persist-frames.ts:7`. `window-frame-memory.ts` defers the store to first use inside `save` and `restorable`, both async, so the disk half is still reachable. The Windows branch reads its own `readFrame` in `src/platform/windows/window-state-adapter.ts:91` and its `defaultStateRoot` now loads inside the win32 arm of `loadPlatform` (`src/app-loop.ts:66`), which is awaited. `src/plugins/window-frame-memory.test.ts` and `window-persist.test.ts` pass.
- **Nothing imports a value from the two type files.** `types.ts` and `types-testing.ts` export only types and interfaces, so `export type *` erases nothing anyone can call; `bun check` over 1826 files is clean.
- **No launch cost regression I can prove here, and no duplicate registration.** `registry.register` type-checks a deferred definition without building it (`typeof plugin.commands === "object"` returns the proxy), `reportNativeGaps` skips deferred entries, and nothing on the start path calls `commandsOf` or `materialise`.
- **Runs:** `bun check` clean, `bun run check:lines` PASS, and 86 tests across 20 files pass (`lazy`, `window-frame`, `window-frame-memory`, `window-persist`, `window-persist-all`, `keychain-registry`, `registry-prototype`, `late-handler`, `runtime-feature-plugins`, `runtime-plugins-mount`, `crash-guard` launch/identity/start/record, `child-env`, the four `wrapper` files, `menu-startup-lazy`, `status-bar-lazy`). No e2e, no app launch, no activation. Scratch probes were written under the session temp dir and deleted.

## Not settled by reading, and what would settle it

- Whether the packed tarball still bundles every `require` target through `verify:package`'s pack-and-install path, as opposed to a build from the worktree. Settle with `bun run verify:package`, then a packaged app whose page calls one deferred namespace.
- Whether `--trim` keeps a lazy module whose only reference is a `require` inside a closure in a tree larger than this one. Settle by compiling a fixture app with `--trim` and grepping the binary for one symbol per namespace, which is what I did here at this tree's size.
- The measured module count before an entry's first line. Settle by the startup budget probe that counts modules, not by reading.

## The one I would not land without a gate

Finding 1. `e2e:dev:size` is the gate that covers it, and it is not in the standard gate list, so it is the run I would require before landing `perf/boot-modules`.
