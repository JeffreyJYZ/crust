# Report — refuse a stale prebuilt shim (00-guard)

## Audit findings

- Build-time lookup lives in `src/packaging/native-resolve.ts:63-103`; the `dist/native` branch
  (`:71-78`) accepts the first existing file with no freshness check, and returns `source: "dist"`.
- Runtime lookup (`src/platform/darwin/shim-loader.ts:92-119`) is a separate first-existing-wins
  loop; it reads `cwd/dist/native` built by `shimCandidates` (`:40-49`).
- `scripts/build-native.ts:81-128` compiles `dist/native/<name>` from the same `shimSource`
  (plus `auditSource` on darwin, `:52-56`) that TinyCC compiles, and writes its intermediate C to
  `dist/native/.build/<target>.c` (`:85-90`). It writes **no source-hash sidecar beside the artefact**.
- The only hash at hand is `nativeSourcePath` in `src/native-source.ts:65-68` — sha256-16 of the
  *shipped source text*, used to name the TinyCC cache file. Nothing records that hash on the
  built dylib, so a content comparison would require a new sidecar written by `build-native` and
  read by resolution. That widens the change into build code and creates a second contract to keep
  in sync.
- `~/.cache/crust/native/<tag>/<name>` is verified by size and optional digest in
  `native-cache.ts:79-99`. It is keyed by release tag and is correct for that tag even if a
  checkout's sources move. Real users use this path or the release asset, never `dist/native`.

## Shape chosen

**mtime, scoped to the `dist/native` override only.** Compare the newest `.c` file under
`src/platform/<platform>/shim/` (recursively — darwin has `shim/downloads/`) against the artefact's
mtime. Newest source strictly newer than the artefact means stale.

Why mtime, not a content hash: no hash is recorded on the artefact today, so content comparison
would need a new sidecar from `build-native` plus a reader in resolution — a second contract for a
guard that is only about the author loop. mtime is cheap, matches the reference project's proven
model, and can be fabricated in a hermetic test. Its known weakness (a fresh checkout gives all
sources a new mtime) lands only on the developer who has a `dist/native` override — exactly the
audience the guard is for. A versioned cache entry is never compared, so a normal user cannot be
refused.

The guard lives at the point that decides to use `dist/native`, in `resolveNativeLibrary` — not in
the runtime loader. `crust build` is the path that produced the wrong measurement: it bundles the
artefact, so refusing there stops the stale library before it reaches a test. `crust dev`'s TinyCC
fallback is unchanged, and `bun run build:native` remains the documented fix for both paths.

## Named error and escape hatch

- Error class `StaleNativeError` (`name === "StaleNativeError"`). Message names the artefact path,
  the newer source path, `bun run build:native`, and `CRUST_ALLOW_STALE_NATIVE`.
- Env var `CRUST_ALLOW_STALE_NATIVE=1` downgrades the refusal to exactly one warning line and
  proceeds. Named in the error message and in `SKILL.md`.

## Tests

Hermetic, using temp dirs with fabricated mtimes and no real `dist/native`:

1. stale artefact → `StaleNativeError`, message names source, artefact, `bun run build:native`, env;
2. fresh artefact → resolves as `dist`;
3. escape hatch → one warning line, resolves as `dist`;
4. a versioned cache entry with a newer shim source → still `cached`, never refused;
5. no source tree (installed/compiled context) → no refusal.

## Reference used

`~/dev/monorepos/quarry/src-tauri/src/build_task/cmake_model/tests_staleness.rs` — a Rust build
model that decides whether a configure is needed by comparing written mtimes of its input tree
against a record of the last completed configure, with tests that `set_modified` to fixed epochs
instead of waiting on wall-clock time. The lesson copied: make the comparison a pure function of
paths the caller supplies, and fabricate mtimes in tests. The sidecar half is deliberately not
copied, because crust's artefact has no such record.

## Verification

All commands run in the foreground and awaited in the same call on `fix/stale-native-guard`:

- `bun check` — no type errors in 1,445 files.
- `bun test src/packaging/native-stale.test.ts src/packaging/native-resolve.test.ts` — 12 pass, 0 fail.
- `bun run test` (the whole suite) — 3,349 pass, 1 skip, 0 fail across 553 files.
- `bun run check:lines` — PASS, every file under 200 lines.
- `bun fmt --check <my five paths>` — all formatted. The repo-wide `bun fmt --check src` returns
  exit 1 on **32 pre-existing files, none of them mine**; they were left untouched, because a
  tree-wide format sweep would rewrite other lanes' in-flight work.
- `bun run skill:check` — PASS (command table current). `bun run check:changelog` — PASS.
- `bun run site:build` and `bun run check:links` — PASS, 65 routes, every internal link resolves.

`git status --short` shows only the files listed above; no build artefact was added and no commit,
push or CI watch was made.
