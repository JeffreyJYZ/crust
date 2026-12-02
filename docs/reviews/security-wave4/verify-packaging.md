# Verify — package format validation and native-extension binding names

Source-level verification only. No app launch, no GUI, no e2e, no process spawn beyond reading files.
Claims about appimagetool's runtime output and notarization are not executed here; the exact platform
checks that would settle them are named under each finding.

## Verdict table

| item | verdict | severity (mine) | decisive file:line | reason |
|---|---|---|---|---|
| 5 — formats not restricted to host | confirmed but overstated | Low | `src/cli/package/format.ts:16-29`; `src/packaging/appimage.ts:82-85` | Every format parses on every host and builders only `stat`; consequence is a broken artefact from an explicitly cross-host request, not a security boundary. |
| 6 — wrong library filename in bindings | confirmed but overstated | Low | `scripts/native-extensions.ts:51`; `src/packaging/extension-compile.ts:47`; `src/packaging/extension-bindings.ts:97` | Compiler writes `clock.dylib`/`libclock.dylib`, generator emits `zigclock.dylib`/`rustclock.dylib`; dev-only example, explicit `dylib` option exists, and an e2e load test exists but is out of CI. |
| paragraph before 7 — older Developer ID sidecar claim outdated | confirmed retraction (old defect already fixed) | n/a | `src/packaging/sign.ts:46,144`; `src/cli/sign.ts:63` | `signApp` signs nested sidecars with the Developer ID before sealing the bundle, and `build --sign` passes them. |

## 5 — package formats are not restricted to the host

**What the code does.** `parseFormats()` (`src/cli/package/format.ts:16-29`) only checks membership in
`FORMATS` (`:6`, `:11-13`) and de-duplicates; there is no `process.platform` anywhere in the file. The
no-flag default is `dmg` (`:17`), consumed by `argv.ts:73,122` and `package.ts:93`. The artefact lookup
*is* host-specific, as claimed: `findBuildArtifact()` (`src/cli/util.ts:175-189`) returns a `.app` on
darwin (`:180`) and a flat binary elsewhere (`:181-188`). Builders verify existence only: `dmg.ts:31-36`
`isDirectory()`, `appimage.ts:82-92` `isFile()` for binary and icon, `nsis.ts:134-139` `isDirectory()`.
None reads ELF/Mach-O/PE magic or compares format to host. `package.ts:30-98` has no cross-compile
refusal before any builder runs.

**Reachability.** `buildApp()` always compiles a flat `dist/crust-app` (`src/packaging/build.ts:63,84-85,106-112`)
and only *copies* it into the `.app` on darwin (`:117-130`), so the Mach-O remains beside the bundle.
`appImageOptions()` points the AppImage builder at that directory and binary (`src/cli/package/options.ts:16,47-48`).
So `crust package --format appimage` on a Mac with `appimagetool` installed packs the Mach-O into an
AppDir and returns `ok: true` (`appimage.ts:139-162`). Conversely, bare `crust package` on Linux/Windows
defaults to `dmg`, receives the flat binary, and `dmg.ts:31-36` throws the misleading "run the build and
sign steps first".

**What that means.** Real correctness/UX defect, reachable as described. Severity Low, downgraded from
Medium: the operator explicitly requested a foreign format (or used the per-host dmg default on a host
that cannot produce it), and the packed bytes are the app's own binary. No privilege boundary, secret
or integrity check is crossed. `format.test.ts:23-25` asserts every listed format parses on this host —
a test that encodes the missing guard and must change with the fix.

**Smallest fix.** Make `parseFormats(values, platform = process.platform)` reject a format whose target
differs from `platform`, pass `process.platform` from both `argv.ts` call sites, and keep an explicit
opt-in override if cross-building is ever wanted. `findBuildArtifact` already has the platform concept
(`util.ts:163-179`). A magic-byte check in the builders is optional extra defence, not required once
format is gated.

**Test needed.** Yes: a platform-parameterised `format.test.ts` (darwin rejects `appimage`/`nsis`;
win32/linux reject `dmg`), plus an `appimage.test.ts` case refusing a non-ELF binary if the magic check
is added. Runtime consequence not executed here: Linux CI's `e2e:appimage` (`.github/workflows/ci.yml:325-326`)
is the exact check for an AppImage whose payload cannot exec, if such proof is wanted.

## 6 — native-extension binding generation picks a filename the compiler did not write

**The two strings, explicitly.**

- Compiler output: `dylibName()` (`src/packaging/extension-compile.ts:41-49`) takes `stem =
  basename(file, extname(file))` (`:46`), prefixes `lib` for rust off Windows (`:47`), and appends the
  host suffix from `extension-tools.ts:22-26`. For the plan's sources: `clock.zig` on darwin →
  `clock.dylib`; `clock.rs` on darwin → `libclock.dylib` (linux: `clock.so`, `libclock.so`; win32:
  `clock.dll` for both). That name goes to the compiler at `:58,63,67` and is returned as
  `result.output` at `:100`.
- Generated module: `renderBindings()` at `src/packaging/extension-bindings.ts:97` uses
  `options.dylib ?? \`${options.name}${dylibSuffix()}\`` and emits it as
  `const DYLIB = join(import.meta.dir, …)` at `:111`. With plan names `zigclock`/`rustclock`:
  `zigclock.dylib` and `rustclock.dylib` on darwin (`.so` on linux, `.dll` on win32).

**What the code does.** `scripts/native-extensions.ts:36-37` pairs source `clock.zig` with name
`zigclock` and `clock.rs` with `rustclock`; `:42` compiles; `:51` calls `writeBindings({ outDir,
name, symbols })` with **no** `dylib`, even though `result.output` is available (`:52` only prints it).
The generated modules therefore `dlopen` names the compiler never wrote. Cross-platform half also
holds: `dylibSuffix()` defaults to `process.platform` (`extension-tools.ts:22`), so a module generated
on macOS carries `.dylib` and cannot open the `.so` a Linux build emits.

**Correction to the finding.** It is wrong that no test verifies the generated module loads the
compiler's output. `scripts/e2e-native.ts:68` runs this same build script, `:76-83` stats the compiler's
`clock.dylib`/`libclock.dylib`, and `:86-104` starts a real `crust dev` and asserts both `zigclock.now`
and `rustclock.now` answers — an end-to-end load check that would fail on the default names. But
`e2e:native` is only a package script (`package.json:59`) and appears in no workflow; `.github/workflows/ci.yml`
runs e2e package, e2e, parity, fullscreen, notes, single, dev react, window, dogear, preview, browser,
appimage and nsis, but no native suite. `examples/native/extensions/generated/` is gitignored
(`.gitignore:23`), so a fresh clone has no generated modules until someone runs the script, and CI
never runs it. Also stale: `examples/native/extensions/zigclock.ts:5` and `rustclock.ts:5` still claim
the generated module opens `clock.dylib`/`libclock.dylib`, which the current generator does not do.

**What that means.** Severity Low, downgraded from Medium: the only in-tree caller is the dev-only
native example (`examples/native/README.md:40`), `renderBindings` has a working explicit `dylib` option
(`extension-bindings.ts:27`; test at `extension-bindings.test.ts:94-97`), and no shipped runtime path
calls `writeBindings`. The mechanism is real and would break a regenerated example, but nothing in a
released bundle loads these files.

**Smallest fix.** At `scripts/native-extensions.ts:51`, pass `dylib: basename(result.output)` into
`writeBindings`. Stronger: let one function derive the name from source + kind + platform and use it in
both `dylibName()` and `renderBindings()`, so the two cannot drift; also fix the two stale example
comments.

**Test needed.** Yes: one combined test (fake compiler seams) asserting the generated `const DYLIB`
equals `basename(compileExtension(...).output)` for zig and rust on darwin/linux/win32. Today `extension-bindings.test.ts:19-22`
and the compile tests each assert only their own half. The existing `e2e:native` already covers the
runtime half but needs wiring into CI to gate it.

## Paragraph before 7 — older report's Developer ID sidecar claim

**Verdict: confirmed retraction; the older defect is already fixed.** `signApp` accepts `sidecars`
(`src/packaging/sign.ts:42-46`), builds `targets = [...nativeLibraries, ...(options.sidecars ?? []),
appPath]` (`:144`) and signs each in that order (`:147-149`) with the same identity, secure timestamp,
runtime option and entitlements, before the bundle seal. `sign.test.ts:86-137` asserts that exact argv
and order. The caller path is wired too: `src/cli/sign.ts:28-33` resolves declared names to
`Contents/MacOS` paths, `:50-64` passes them to `signApp` in `developer-id` mode, and
`src/cli/build/stages.ts:80-85` supplies `config.build?.sidecars` from `build --sign`. Verification uses
`--strict --deep` (`src/cli/sign.ts:67-74`), which would fail on an ad-hoc nested binary.

The remaining ad-hoc helper `signSidecars()` (`src/packaging/installers-sidecars.ts:56-72`) is the
plain build's initial pass, which `signStage` replaces before notarization; it does not contradict the
retraction. No test needed. Not executed here: no Developer ID certificate on this machine, so proof
is the fake-exec argv assertions.
