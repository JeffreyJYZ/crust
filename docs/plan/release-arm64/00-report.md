# Report — why `build (bun-windows-arm64)` could not find bun

Scope: `.github/workflows/release.yml` only. `v0.2.29`'s release run 46359302667 ran this same leg green,
so the target itself is not broken — something about the 2026-12-01 run was.

## 1. The workflow as it stands (`:88-111`)

The matrix entry is unchanged since 11-29:

```yaml
                    # A native arm runner, not `windows-latest` with a cross-compile:
                    # ...
                    - target: bun-windows-arm64
                      runner: windows-11-arm
```

and the install step was, for all six legs, one unpinned-by-URL action:

```yaml
            - uses: oven-sh/setup-bun@v2
              with:
                  bun-version: 1.4.4
```

## 2. What `setup-bun@v2` actually does on ARM64 Windows

Read from the action at the SHA the run fetched (`0c5077e51419868618aeaa5fe8019c62421857d6`), not from
its README:

- `src/download-url.ts` computes the asset name as
  `bun-${os}-${getArchitecture(os, process.arch, resolvedTag)}...zip`.
- `src/utils.ts`:

```ts
// First Bun version that ships native Windows ARM64 binaries.
const WINDOWS_ARM64_MIN_VERSION = "1.3.10";

export function getArchitecture(os, arch, version) {
  if (os === "windows" && (arch === "aarch64" || arch === "arm64")) {
    if (!hasNativeWindowsArm64(version)) { /* warn */ return "x64"; }
  }
  if (arch === "arm64") return "aarch64";
  return arch;
}
```

  and `hasNativeWindowsArm64` treats a non-semver version such as `canary` as native. So on
  `RUNNER_ARCH=ARM64` with `bun-version: 1.4.4` it selects `bun-windows-aarch64.zip` natively. It never
  ignored the arch, and it has no `arch` input — the arch comes from `process.arch` plus that version gate.

Confirmed against the real run, two independent ways:

- The run's cache key is `bun-xkUuKam78IJZnymCpIJthMZ/HBk=`, and `sha1` of
  `https://github.com/oven-sh/bun/releases/download/bun-v1.4.4/bun-windows-aarch64.zip` is exactly that
  string. (`bun-windows-x64.zip` hashes to `VBkI/L2U9fmAfJpW9o/+NuykrVo=`, the *x64* leg's key.)
- v0.2.29's arm64 leg logged `Using a cached version of Bun: 1.4.4+38afee6c8` on the same key, then built
  and uploaded `crust-0.2.29-windows-arm64.exe`.

So: the action picked the right artefact. It then took the **cache path**, and the cache restore is where
it died.

## 3. What failed, precisely

`build (bun-windows-arm64)`, job `142546074949`, log lines 124-136:

```
##[group]Run oven-sh/setup-bun@v2
with:
  bun-version: 1.4.4
  no-cache: false
Cache hit for: bun-xkUuKam78IJZnymCpIJthMZ/HBk=
Received 48452779 of 48452779 (100.0%), 48.3 MBs/sec
Cache Size: ~46 MB (48452779 B)
[command]"C:\Program Files\Git\usr\bin\tar.exe" -xf D:/a/_temp/d21971a7-.../cache.tzst -P -C D:/a/crust/crust --force-local --use-compress-program "zstd -d"
Cache restored successfully
##[error]Error: Unable to locate executable file: C:\Users\runneradmin\.bun\bin\bun.exe. ...
```

The action's own sequence (`src/action.ts`) is: restore the cache into `bunPath`, call
`getRevision(bunPath)` (`bun --revision`, then `--version`) to decide the restore was good, and only
download when that returns nothing. Here `restoreCache` reported success, then the very next thing it does
— executing `C:\Users\runneradmin\.bun\bin\bun.exe` — raised `Unable to locate executable file` from
`@actions/io.which`, so `revision` stayed undefined and the action reported that as the failure rather
than falling through to a download. The `setFailed` text is `which`'s, not a "bun missing after download"
check.

The cache payload is a tar containing the absolute member the save recorded. The two arms are an
only-variable:

| run | date | `GITHUB_WORKSPACE` | result |
| --- | ---- | ------------------ | ------ |
| v0.2.29 arm64 | 2026-11-30 | `C:\a\crust\crust` | green, cache restored, `1.4.4+38afee6c8` |
| v0.2.30 arm64 | 2026-12-01 | `D:\a\crust\crust` | `Unable to locate executable file` right after `Cache restored successfully` |

Same image (`win11-vs2026-arm64/20261123.225`), same runner version `2.338.2`, same cache key, same
`bun-version` — the workspace drive moved from `C:` to `D:` between the two runs, and
`actions/toolkit`'s cache restores with `-C ${GITHUB_WORKSPACE}` while the archive's member names carry
the drive they were saved under. `Cache restored successfully` is only tar's exit status; the file it
claims to have written is not necessarily at the path the action then probes. And because
`@actions/cache` will not overwrite an existing key, a save that landed a wrong-drive entry can be re-handed
to every later run of that key.

The same fault hit `windows-arm-runtime` (job `142545931331`) on the same tag, 40 s earlier, with the same
two lines. That is not a coincidence two workflows could have; it is one cache/workspace interaction.

I cannot prove the archive's member layout from here (the `.tzst` is a private Actions artefact, and the
run is over), so the mechanism above is the best-supported reading, not a direct dump. The observable facts
are: restore succeeded, the following exec of the restored path failed, and the only environmental change
against two green days is the workspace drive.

## 4. The fix chosen

Keep the target. Two changes, both in `release.yml`:

1. **The arm64 leg stops going through version resolution and the cache.** It installs the same pinned
   release by explicit URL and with `no-cache: true`:

   ```yaml
            - name: install Bun from the pinned arm64 zip
              if: matrix.target == 'bun-windows-arm64'
              uses: oven-sh/setup-bun@v2
              with:
                  bun-version: 1.4.4
                  bun-download-url: https://github.com/oven-sh/bun/releases/download/bun-v1.4.4/bun-windows-aarch64.zip
                  no-cache: true
   ```

   `src/action.ts` returns a `customUrl` unchanged from `getDownloadUrl`, and `isCacheEnabled` returns
   false for a custom URL, so this leg can never be served a stale or wrong-drive entry again — the failure
   mode is removed, not just worked around. This is preferred over `no-cache: true` alone: a URL pin also
   fixes *which* artefact is fetched, so the leg's toolchain is named in the workflow instead of derived
   from `process.arch` plus a version gate in a third-party action.

2. **The other five legs keep `oven-sh/setup-bun@v2` with `bun-version: 1.4.4`** (now `if: matrix.target
   != 'bun-windows-arm64'`), because their caches work and the pinned version is what decides the binary's
   bytes. The comment at `:102-108` is untouched and still applies.

3. Because a URL pin hides the version inside the path, the leg asserts the binary it got:

   ```yaml
            - name: prove bun is the pinned version
              if: matrix.target == 'bun-windows-arm64'
              shell: pwsh
              run: |
                  $version = (bun --version).Trim()
                  if ($version -ne "1.4.4") { throw "bun $version, expected 1.4.4" }
   ```

   A future bump that edits only `bun-version` fails here by name instead of silently building with 1.4.4.

Not chosen: dropping the target. It produced `crust-0.2.29-windows-arm64.exe` on 11-30 and is in
`scripts/release/targets.ts` (`bun-windows-arm64`), `scripts/build-native/plan.ts`
(`crust-shim-windows-arm64.dll`) and `src/platform/windows/shim-loader.ts` — a real product surface, and
the verifier's `missing v0.2.30 has no asset named crust-0.2.30-windows-arm64.exe` is the correct
complaint.

## 5. What was verified here, and what was not

- `ruby -ryaml -e 'YAML.load_file(".github/workflows/release.yml")'` — parses; step order for the arm64
  leg is checkout, URL install, version assertion, `bun install`, MSVC, `cl`, shim, build, attach.
- `bun run scripts/release/native-asset.ts --help` — the tool loads and prints its usage (it exits non-zero
  on `--help` by design: `FAIL pass --dir and --target`).
- **Not** runnable here: a `windows-11-arm` runner. I cannot execute the fixed leg, cannot confirm the zip's
  inner layout, and cannot verify the new cache path works on Windows.

The next tag's run must show, on `build (bun-windows-arm64)`:

1. `Downloading a new version of Bun: https://github.com/oven-sh/bun/releases/download/bun-v1.4.4/bun-windows-aarch64.zip`
   (or no cache line at all), never `Cache hit for: bun-xkUuKam…`.
2. `bun 1.4.4` from the assertion step.
3. `crust-0.2.30-windows-arm64.exe` attached, and `verify assets` listing it `PASS`, not `missing`.
4. `publish verified release` running, i.e. the release leaving draft.

## 6. The second victim, and the drive-letter evidence

`windows-arm-runtime.yml` (`runs-on: windows-11-arm`, `:40`) installs Bun the same way and failed on the
same tag, 40 s earlier — job `142545931331`:

```
09:45:50.121  Cache hit for: bun-xkUuKam78IJZnymCpIJthMZ/HBk=
09:45:51.222  tar.exe -xf D:/a/_temp/aa0ca804-.../cache.tzst -P -C D:/a/crust/crust ...
09:45:51.641  Cache restored successfully
09:45:51.654  ##[error]Error: Unable to locate executable file: C:\Users\runneradmin\.bun\bin\bun.exe.
```

Same key, same tar member, same second-long gap between "restored" and "cannot find". It now carries the
identical remedy: explicit `bun-download-url` for `bun-windows-aarch64.zip`, `no-cache: true`, and a
`bun --version` assertion folded into the existing arm64 check (which already had an unexplained
`bun --version` line — it now proves 1.4.4 instead of printing whatever arrived).

### The drive letter, quoted

Same image, same repository, same job name, two days apart — the workspace is the only variable:

| when | job | image | `Working directory is` |
| --- | --- | ----- | ---------------------- |
| 2026-11-18 06:57 | `runtime proof (windows-11-arm)` `134634794289` | `win11-vs2026-arm64/20261112.217` | `C:\a\crust\crust` |
| 2026-11-30 05:23 | `runtime proof (windows-11-arm)` `141650595906` | `win11-vs2026-arm64/20261123.225` | `C:\a\crust\crust` |
| 2026-11-30 05:24 | `build (bun-windows-arm64)` `141650659896` | `win11-vs2026-arm64/20261123.225` | `C:\a\crust\crust` |
| 2026-12-01 09:45 | `runtime proof (windows-11-arm)` `142545931331` | `win11-vs2026-arm64/20261123.225` | `D:\a\crust\crust` |
| 2026-12-01 09:46 | `build (bun-windows-arm64)` `142546074949` | `win11-vs2026-arm64/20261123.225` | `D:\a\crust\crust` |

Every green run is `C:\a\crust\crust`; both failures are `D:\a\crust\crust` on the *same* image build
(`20261123.225`) that had already run this job green the day before. The cache entry
`bun-xkUuKam78IJZnymCpIJthMZ/HBk=` was created 2026-11-18 06:57 (the first of the `C:` rows, which is the
run whose log says `Downloading a new version of Bun: …bun-windows-aarch64.zip` — the very download that
saved it). It was then restored on `C:` three times green, and on `D:` twice, failing. So the mechanism is
fixed content, not a race: the entry the restore hands back was written on `C:`, and both failures are the
first runs after the workspace moved. What the archive's member names look like cannot be dumped from here
(it is a private Actions artefact and the run is over), so the exact tar-level reason is inference — but
the correlation is exact, and `no-cache: true` removes the restore path altogether, so the fix does not
depend on which of the two tar behaviours it is.

### Other arm runners

`rg -n "runs-on" .github/workflows/` gives exactly two Windows-arm consumers: the release matrix's
`bun-windows-arm64` leg and `windows-arm-runtime.yml`. `ci.yml` and `windows-fetch-proof.yml` also use
`setup-bun@v2`, but on `windows-latest` / `ubuntu-latest` / `macos-latest` (`ci.yml:42,264,334,402`,
`windows-fetch-proof.yml:27`). They are not on `windows-11-arm`, so they hit the x64 keys
(`VBkI/L2U9fmAfJpW9o/+NuykrVo=`, whose archive is the same *shape* of risk on a drive move, but no arm64
`which`-style failure is in evidence there and they are outside this change's ownership). Left untouched,
and named here rather than silently.

There is no Windows arm64 job anywhere else, so two files were the whole surface. The real remedy for both
would be to stop caching `~/.bun/bin/bun` at all on arm64 runners; `no-cache: true` on a URL-pinned install
does that only for these two legs, which is why the third option from the brief — pin and `no-cache` — is
the shape used.

## 7. Operational consequence

A workflow change does not retro-apply: `v0.2.30`'s run already exists and will stay failed. Its draft
release stays a draft until a later tag ships a green matrix — nothing here rewrites, moves or deletes a
published tag. `windows-arm-runtime` on `v0.2.30` is likewise stuck red for that tag; the remedy lands on
the next tag or a `workflow_dispatch` run.

