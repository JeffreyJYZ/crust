# G — re-measure the pump fix against a freshly built shim

Branch `fix/occlusion-hold`, one tree, no worktree. No commit, no push, no CI watch.

## Build

Command run from the repo root, foreground, awaited:

```
bun run build:native
```

`package.json:60` maps it to `bun run scripts/build-native.ts`. That script writes the source from
`auditSource(shimSource)` — the current `shim/50_app.c` included — into `dist/native/.build/`
and compiles it with the contract command:

```
/usr/bin/clang -dynamiclib -O2 -framework AppKit -framework Foundation -framework WebKit \
  -framework CoreFoundation -arch arm64 \
  -o dist/native/libcrust-shim-darwin-arm64.dylib \
  dist/native/.build/bun-darwin-arm64.c
```

Result: `symbols 87 declared, 0 missing (dlopen)`, `build-native PASS bun-darwin-arm64`.

## Artefact proof, by bytes not hope

| | before | after |
|---|---|---|
| `dist/native/libcrust-shim-darwin-arm64.dylib` mtime | `2026-11-29T19:45:16+0800` | `2026-11-30T13:08:01+0800` |
| bytes | 72,768 | 72,720 |

`git log -1 --format=%cI -- src/platform/darwin/shim/50_app.c` = `2026-11-30T12:55:32+08:00`
(`7c75860`). The old artefact predates the fix; the new one postdates it.

Disassembly-free check used, not a guess: `rg` on the actual compiler input
`dist/native/.build/bun-darwin-arm64.c` shows `int painting = shim_any_window_painting(app);`
at `:652`, `nextEventMatchingMask:untilDate:inMode:dequeue:` at `:655`, the comment
`Every tick still services events` at `:663` and `if (!painting) result = -1;` at `:664`.
So the dequeue and dispatch precede the backoff in the bytes clang compiled.

Route proof, `bun scripts/probe-shim-origin.ts`:

- before: `{"origin":"dist","path":"…/dist/native/libcrust-shim-darwin-arm64.dylib","bytes":72768,"symbols":87}`
- after: same path, `bytes:72720`.

The live control below is the second, stronger proof that the fixed code is active.

## Control arm

Measured directly through `probe-run -q -c 'bun scripts/capture-prime-probe.ts eval-control'`
(never fronted; child exits itself and restores focus). The `snapshot-prime-live.test.ts` control
assertion was already deleted by another lane, so the suite cannot report this arm; the raw probe is
the only honest measurement.

Before rebuild, on the stale dylib:

```
{"mode":"eval-control","ms":2503,"result":"stalled",
 "before":{"composited":0,...},"after":{"composited":0,...}}
```

After rebuild, on the new dylib:

```
{"mode":"eval-control","ms":71,"result":"settled:ok",
 "before":{"composited":0,...},"after":{"composited":0,...}}
```

The unprimed control now settles where it previously stalled. That is the fix being active. The
local 2503 ms stall was the stale shim, not a platform difference; the audit's precedence claim
(an existing `dist` artefact wins over a source-compiled one) was correct, and `pump-gate.md`'s
"CI settles, this Mac stalls" conclusion was drawn from the stale artefact.

## Discriminating tests

Both driven under `probe-run -q -c`, sequentially, so two GUI children never fight over focus.

```
bun test src/platform/darwin/snapshot-prime-live.test.ts
  3 pass / 0 fail / 21 expect() calls [11.62s]

bun run e2e:occlusion
  e2e-occlusion: PASS  42/42 assertions  23.7s
```

Every e2e arm reported `pids=[]`, `not active`, `never fronted`, and `scratch gone`. Pointer values
came from read-only `CGEventGetLocation`. A final `ps` check found no surviving probe or app process.

## What a fresh launch loads

Runtime order is `beside-executable (Contents/Frameworks)` → checkout `dist/native` → TinyCC
(`shim-loader.ts:40-49,92-119`); build-time resolution is `dist/native` → version-tagged cache →
release asset (`native-resolve.ts:63-101`).

- App built from this checkout **before** the rebuild: the stale 2026-11-29 dylib, copied from
  `dist/native` into `Contents/Frameworks`, then dlopened as the bundle candidate. Fix absent.
- App built from this checkout **after** the rebuild: the new 13:08 dylib from `Contents/Frameworks`
  (and any `crust dev` from the repo root now loads the new `dist/native` file directly). Fix present.
- App built from a **published crust release**, with no checkout `dist/native`, still resolves
  `~/.cache/crust/native/<tag>/libcrust-shim-darwin-arm64.dylib` or the release asset — both keyed
  on the release tag, both from 2026-11-29. Those users keep the stale shim until a tag ships a
  rebuilt artefact. This rebuild does not change that path.

No cache directory was deleted. The stale entries remain at
`~/.cache/crust/native/v0.2.27/` and `~/.cache/crust/native/v0.2.28/` (both
`libcrust-shim-darwin-arm64.dylib` dated 2026-11-29); they did not block this proof, so clearing
them is left to the owner.
