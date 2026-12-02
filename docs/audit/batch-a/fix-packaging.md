# Packaging failure paths — batch-a

Scope: the packaging half of §8.3/§8.4 plus the untested failure paths the task named. Tree
`/Users/jyz/dev/worktrees/crust/batch-a` at `604216a` (batch `1b626a0` on top). No commit, no tag,
no GUI, no e2e. Every fix has a test that was run against the pre-fix code where the defect could
be reproduced.

## 8.3.1 — refused `--format` silently swallowed: **not a defect at this commit**

Measured, not inferred:

```
$ bun src/cli/index.ts package --format appimage --dir /tmp/crust-format-probe
crust: format "appimage" cannot be built on darwin — this host can build dmg
run "crust --help" for usage
own-exit=1
```

The refusal reaches the user through `validate()` (`src/cli/argv.ts:120-124`) before the command
runs, and the exit status is the command's own, not a pipeline's. The audit's "exits 0 after
building a dmg" came from reading a piped status. `translate()` still drops a failed parse at
`argv.ts:74`, which is harmless only because `validate` is the gate that runs first — that is
recorded here, and the parser was left alone.

**Added anyway, because the second half was real:** `package.ts:93` defaulted a no-flag
`crust package` to `["dmg"]` on every host, so bare `crust package` on Linux/Windows ran a builder
that cannot work there and failed with "run the build and sign steps first". It now uses
`hostFormat()` (the decision the format parser already encodes) and refuses an unknown host by name.

- Test: `src/cli/package.test.ts` › "bare crust package uses the host's format, not a hardcoded dmg"
  (runs the Linux host through `PackageSeams.platform` and asserts the appimagetool line, no dmg).
- Test: `src/cli/cli-contract.test.ts` › "--format is refused through the CLI entry point", which
  spawns `index.ts` for every foreign format and asserts exit 1, empty stdout, and the message
  naming the format, the host and what it can build.

## 8.4.1 — a failed ad-hoc sign left an unsigned app on disk: **fixed**

`assembleApp` renames the staged tree into `dist/<name>.app` (`app.ts:167-168`) and `signAdhoc` ran
afterwards (`build.ts:170`), so a `codesign` failure propagated out of `crust build` and left a
complete-looking, unsigned bundle that `crust package` would pack.

- `src/cli/build/sign-adhoc.ts`: signs inside a `try`; on any failure it removes `assembled.appPath`
  and rethrows the original error. Seams (`exec`, `sign`) were added so the path is provable without
  a certificate on the machine.
- Test: `src/cli/build/sign-adhoc.test.ts` › "a failed bundle seal removes the app directory and
  rethrows the codesign failure" and "a failed sidecar signature also removes the app directory".
  Both fail on the old code (verified by stashing the fix: 2 fail), and assert the on-disk bundle is
  gone, not just the message.

## Failure paths nobody had tested

### Interruption mid-compile — truncated `dist/crust-app` (fixed)

`bun build --compile` writes its outfile incrementally. A run killed mid-write left a truncated
`dist/crust-app` that `findBuildArtifact` and `crust package` treat as the build, and the old path
also reused a fixed staging filename, so a stale partial could be picked up.

- `src/packaging/build-compile.ts` (new, split from `build.ts` for the 200-line cap): each run
  compiles into a `mkdtemp` directory it owns and `rename`s only a whole binary into place, so the
  previous artefact survives a failure and two concurrent builds cannot compile over each other.
  `build.ts` is now 135 lines and calls `compileApp`.
- `src/packaging/appimage.ts` / `nsis.ts`: a packer that exits non-zero now removes the truncated
  `.AppImage` / `-setup.exe` it may have written before reporting, so a killed pack cannot leave a
  shippable-looking artefact.
- Tests: `src/packaging/build-compile.test.ts` › "a compile that writes a partial file and throws
  leaves the previous binary intact", "a compile that exits cleanly but writes nothing fails without
  replacing the old binary", "two concurrent builds into one output each keep their own complete
  binary"; `appimage.test.ts` › "a failed packer removes the truncated .AppImage it left";
  `nsis.test.ts` › "a failed makensis removes the truncated installer it left";
  `src/cli/build-sidecars.test.ts` now also asserts no `.crust-app-build-*` directory survives.

### Sidecar vanishing after validation — bundle left behind (fixed)

`copySidecars` runs after the `.app` is renamed into place, so a sidecar deleted between config
validation and the copy threw with a correct message and left a complete bundle whose declared
sidecar was absent.

- `src/packaging/build.ts`: the copy is wrapped; on failure the assembled `.app` and the flat binary
  are removed before the original error is rethrown.
- Test: `src/packaging/build-cleanup.test.ts` › "a missing sidecar leaves neither the bundle nor the
  binary behind". Verified failing-first by stashing `build.ts` (1 fail, the bundle remained).

### Disk-full during copy — covered by the same removal

A `copyFile` that fails `ENOSPC` takes the identical path as the missing sidecar above: the throw is
caught, the half-written bundle and binary are removed, and the error propagates. No separate code
was needed; the `build-cleanup` test exercises the wrapper, and `mkdtemp` + rename (compile) means a
full disk cannot corrupt the previous binary either.

### A partially written bundle to `crust run` — no `run` command exists

`crust` has no `run`; the built artefact is launched directly, and `findBuildArtifact`/`doctor` gate
on `isCompleteBundle` (Info.plist + a non-empty `Contents/MacOS`), so a partial bundle is already
refused by name. The gap was the *complete-looking but unsigned* bundle, which 8.4.1 now removes.

## Behaviour changes

- **`crust package` with no `--format`** builds the host's format (`dmg` on macOS, `appimage` on
  Linux, `nsis` on Windows) instead of always `dmg`. On macOS nothing changes. The formats guide
  already documents the host default; the code now matches it.
- **A failed `crust build`** now leaves no `dist/<name>.app` and no flat binary behind, where it
  previously left the assembled bundle. A previous successful build's binary is preserved across a
  failed compile.
- **A failed `appimagetool`/`makensis` run** removes the partial output file it wrote.

## Not fixed, needs a decision

- **A cross-host `--format` override.** The parser refuses every format the host cannot build. If
  cross-building (e.g. `makensis` on Linux emitting a Windows installer) is wanted, it needs an
  explicit opt-in flag; none exists today.
- **`argv.ts:74` still discards a failed parse** in `translate`. Safe because `validate` precedes it,
  but the two functions disagree about who validates; folding parsing into one step is a larger
  change than this lane.
- **Concurrency is last-writer-wins, not a lock.** Two builds into one `dist` now cannot corrupt a
  binary, but the losing build's `.app`/sidecars can interleave with the winner's. A lock file is the
  proper fix and needs a decision on whether concurrent builds are supported at all.

## Gate

Run on the files this lane touched (sibling lanes were mid-edit, so the whole-suite run is not
representative; the failures it reports are in `src/perf`, `src/bridge/client` and `src/plugins`,
none of them changed here):

```
bun check <touched files>   ✓ No type errors in 484 files [64.29ms]
bun test  <touched files>   87 pass, 0 fail (12 files)
bun run check:lines         no file this lane touched exceeds 200 lines
```
