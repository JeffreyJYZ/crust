# H — does a release ship the shim built from the tagged source?

Verdict: **yes.** A pushed `v*` tag rebuilds every shim from that tag's checked-out source. A release cannot publish a stale dylib, because the build step runs on a fresh checkout of the tag and compiles before anything is uploaded.

## 1. Release path, with the deciding lines

`.github/workflows/release.yml` (tag trigger at line 16-18, `tags: ["v*"]`):

- `:100` `- uses: actions/checkout@v7` — each build leg checks out the tag; nothing carries a previous job's workspace.
- `:113` `- run: bun install --frozen-lockfile`
- `:147-148`:
  ```yaml
  - name: build shim ${{ matrix.target }}
    run: bun run scripts/build-native.ts --target "${{ matrix.target }}"
  ```
- `:178` `shim="$(bun scripts/release/native-asset.ts --dir dist/native --target "${{ matrix.target }}")" || exit 1`
- `:184` `gh release upload "$GITHUB_REF_NAME" "$shim" --repo "$GITHUB_REPOSITORY" --clobber`

`scripts/build-native.ts`:

- `:85` `const sourceFile = join(BUILD, \`${target}.c\`);` where `:24` `const BUILD = join(OUT, ".build");`
- `:90` `await writeFile(sourceFile, sourceFor(plan.platform), "utf8");`
- `:53` `if (platform === "darwin") return auditSource(darwinSource);`
- `:100-104` `const command = compileCommand(plan, compiler, sourceFile, linkOut, defFile);` … `run(command);`
- `:99` `const linkOut = plan.platform === "windows" ? join(BUILD, \`${target}.dll\`) : out;` — darwin/linux compile straight to `dist/native/<name>`, overwriting any file there.

`src/platform/darwin/shim-source.ts`:

- `:9` `import app from "./shim/50_app.c" with { type: "text" };` — Bun resolves this text import from the checked-out tag at build time.
- `:44` `export const shimSource = SHIM_PARTS.join("\n");`

`scripts/release/native-asset.ts`:

- `:27-40` `selectNativeAsset()` reads `dist/native`, requires exactly one contract-named shim, and returns `join(dir, names[0])`. It selects the file just built; it never fetches or copies one from elsewhere.

## 2. Does a `50_app.c` edit reach a new tag's dylib?

**Yes.** The deciding line is `release.yml:148` `run: bun run scripts/build-native.ts --target "${{ matrix.target }}"`, backed by `build-native.ts:90` `await writeFile(sourceFile, sourceFor(plan.platform), "utf8");` and `shim-source.ts:9` `import app from "./shim/50_app.c" with { type: "text" };`. The tag's own C bytes are compiled on the runner, verified for symbols (`build-native.ts:120-127`), selected by contract name (`native-asset.ts:38-40`) and uploaded (`release.yml:184`).

It is **not** "yes only because CI has no `dist/native` cache" — no `actions/cache` step exists in `release.yml` at all, and darwin/linux compile straight to the output path (`build-native.ts:99`), so even a warm runner overwrites a pre-existing artefact. The stale-file class would require the build step to be skipped; it is unconditional for every target, including Windows MSVC legs (`release.yml:118-122`).

## 3. Consumer risk

Layout, `src/packaging/native.ts`:

- `:43-45` `nativeCacheRoot()` → `<XDG_CACHE_HOME or ~/.cache>/crust/native`
- `:48-50` `nativeCachePath(tag, name, root)` → `join(nativeCacheRoot(root), tag, name)`

So an app built against `v0.2.29` uses `~/.cache/crust/native/v0.2.29/libcrust-shim-darwin-arm64.dylib` and copies it to `Contents/Frameworks` (`:58-60` `frameworksDir()` → `join(appPath, "Contents", "Frameworks")`). The path is version-scoped: an upgrade gets a new directory.

`src/packaging/native-resolve.ts`:

- `:81-83` `const tag = pin.tag;` then `nativeCachePath(tag, name, ...)` and `nativeCacheMetaPath(tag, ...)`
- `:88-92` on a miss it calls `fetchShimAsset({ tag, name })`, checks `verifyAsset(asset)` and writes the cache.
- `src/packaging/native-cache.ts:9` `const RELEASES = "https://api.github.com/repos/JeffreyJYZ/crust/releases/tags";` and `:37` `` `${RELEASES}/${encodeURIComponent(tag)}` `` — the download is that tag's release asset.
- `:62-70` `verifyAsset()` checks byte size against release metadata and sha256 when GitHub supplies one.

No path hands a new crust version an old shim for a released app: new tag → new cache directory → new asset fetched from that tag's release with size/digest checked. The only override is deliberate and developer-scoped: `native-resolve.ts:70-77` prefers `outDir/native/<name>` before cache/release, labelled `native: dist/native (developer override)`, and `shim-loader.ts:43-48` prefers the bundle's `Contents/Frameworks` at runtime. A `link:` pin stops after `dist/native` and never fetches (`:79`). An app with no pin uses the running CLI's version (`native-pin.ts:28,32,47`), which is also consistent.

## 4. Author loop

For someone editing `src/platform/darwin/shim/50_app.c` in a checkout, the one step that clears the stale prebuilt is **`bun run build:native`** (`package.json:60` → `scripts/build-native.ts`), which rewrites `dist/native/<contract name>` from the current source (`:90`, `:100-104`, `:114`). Deleting `dist/native/libcrust-shim-darwin-arm64.dylib` also works, by dropping to the TinyCC path (`shim-loader.ts:113-118`).

No script does this automatically on source edit. `crust build` does not recompile: `native-resolve.ts:70-77` accepts an existing `dist/native` file without checking its age, which is why the local pump fix was never exercised.

## 5. CHANGELOG

`## [0.2.29]` existed with two `### Added` bullets and no mention of the pump fix. I added one `### Fixed` bullet under that section — symptom first, then the change, no PR number and no line numbers. That is the only edit besides this report.
