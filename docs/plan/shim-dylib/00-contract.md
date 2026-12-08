# Contract: prebuilt shim dylib, TinyCC as fallback

Goal: a released app loads a signed native library that was compiled once in CI. A checkout with no
built artefact still compiles with TinyCC, unchanged.

## Artefact naming

```
darwin   libcrust-shim-darwin-arm64.dylib
         libcrust-shim-darwin-x64.dylib
linux    libcrust-shim-linux-arm64.so
         libcrust-shim-linux-x64.so
windows  crust-shim-windows-x64.dll
         crust-shim-windows-arm64.dll
```

Windows qualifies: `src/platform/windows/shim` is 41 C parts compiled by `cc()` at launch, exactly the
shape this contract replaces (`docs/plan/shim-dylib/01-windows.md`). The C side binds Win32 and
WebView2 by `LoadLibraryA`/`GetProcAddress` itself, so a prebuilt DLL changes only how the shim code
is compiled, not how it resolves the system libraries.

Architecture tokens are Bun's `process.arch` values: `arm64`, `x64`.

The unit is the same source `shimSource` already assembles: 64 C files, one translation unit, every
Objective-C symbol a hand-written `extern`, no SDK headers. Compiled by the platform compiler
(`clang -dynamiclib -O2 -framework AppKit -framework Foundation -framework WebKit -framework
CoreFoundation` on darwin, `cc -shared -fPIC -O2` on linux, with no pkg-config module: the shim has zero includes and resolves GTK and WebKit through dlopen, so linking a -devel module would contradict the design).
Exported symbols are exactly the ones each platform declares (`src/platform/darwin/shim-symbols.ts`, `src/platform/linux/shim-symbols.ts`); nothing is
mangled, so the same FFI declarations work against either build.

## Lookup order at runtime

1. **Beside the executable, in the bundle layout.** `<dirname(process.execPath)>/../Frameworks/<name>`
   (darwin `.app`) or `<dirname(process.execPath)>/<name>` (linux flat binary).
2. **A built artefact in the project**, `dist/native/<name>`, for a checkout that ran the build step.
3. **The artefact the crust package carries**, `<package root>/dist/native/<name>`. This is the
   candidate that makes `crust dev` find a prebuilt library from any working directory: the runtime
   child is spawned from the crust package or the framework cache, never from the app project. A
   compiled crust binary embeds the library and materialises it into that cache with the sources.
4. **`cc()` with TinyCC**, as today. No error, no warning spam; one debug-level line at most.

The same library serves the main shim and every C unit the launch path loads (menu, status bar,
find, navigation, media capture, network, deep link, crash): a unit binds its own symbol table from
the already-loaded path, so one `dlopen` covers all nine `cc()` sites. Audit mode
(`CRUST_SHIM_AUDIT=1`) deliberately skips the prebuilt and compiles each unit, because only a fresh
compile carries that unit's own ownership counters.

The first candidate that exists and loads wins. For the main shim, a candidate that exists but
fails to `dlopen` is a **hard error naming the path**, never a silent fall back to TinyCC, because a
broken shipped artefact must be loud (this is the `0.2.14` lesson: the tree was green and the
artefact was broken).

A unit that the chosen library cannot serve is different: it prints one line naming the library and
the missing symbol, then compiles with TinyCC. The library for a tag can be older than the units the
code reads from it (the tag's asset is immutable, and the cache keeps what it published), and a
broken or partial cache must never be fatal. The main shim still refuses that same library loudly
when it cannot load it at all.

## Resolution at build time

A build has no bundle to inspect yet, so it starts at the runtime order's second candidate and
extends it downward. One decision, in `src/packaging/native-resolve.ts`, feeds every platform:

1. `dist/native/<name>`, a developer-built override, including a `link:` checkout.
2. `~/.cache/crust/native/<release-tag>/<name>`, a private 0700 cache keyed by release tag; a
   sidecar records the size and the release digest so a hit needs no network.
3. The release asset for the tag the app pins (`github:JeffreyJYZ/crust#vX.Y.Z` in its
   `package.json`), else the running CLI's version. Downloaded bytes are checked against the
   asset's size and its `sha256` digest when GitHub supplies one.
4. No library, the app compiles at launch with TinyCC, exactly as before prebuilt shims.

A `link:` pin stops after step 1: a checkout has no release to fetch, and another build's cache must
not silently become this app's shim. Any fetch failure (including HTTP 404) prints one line naming
the reason and falls back; **no build ever fails because the network is down**. The build summary
prints which path was taken: `native: fetched v0.2.26 (darwin-arm64)`, `native: cached`,
`native: dist/native (developer override)` or `native: compiled at launch (no artefact)`.

## What must not change

- Store/global installs (`bun add -g`, `brew`) and `bunx` keep working with **no** prebuilt library:
  they take the TinyCC path, which is why the fallback is not optional. When the package does carry
  one (a checkout that ran `bun run build:native`, a compiled binary with the embedded asset) the
  same shapes load it instead.
- `verify:package` must exercise the dylib path from the packed artefact when one is present, and the
  TinyCC path when one is not.
- Signing: on darwin the dylib is signed with the app (`codesign` nested, before the bundle), and
  `com.apple.security.cs.allow-unsigned-executable-memory` is added **only** when the app will compile
  at launch, i.e. when no dylib is bundled.

## Ownership

- Loader and fallback: `src/platform/darwin/index.ts` and whatever new module it needs.
- Build step and CI: `scripts/build-native.ts` plus the release workflow.
- Packaging, signing, entitlements, `verify:package`: `src/packaging/*` and `scripts/verify-package.ts`.
