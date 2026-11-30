# Windows gate failure on PR #130: diagnosis

## Symptom

Job `141630636425`, `gate (windows)` on PR #130, `src/platform/windows/shim-loader-pe.test.ts`:

```
crust: shim compiler probe failed — cl: exit 2, stderr "Microsoft (R) C/C++ Optimizing Compiler Version 19.52.37029 for x64 ... D9002 : ignoring unknown option '--version' ... D8003 : missing source filename"
error: clang could not start:
(fail) a real DLL beside the exe loads through dlopen [5205.95ms] — timed out after 5000ms
```

The warning names only `cl`, so the probe accepted `clang` and the compile ran
`windowsCompileCommand(..., "clang")`. `Bun.spawnSync` answered `exitCode === null`,
empty stderr: the process never started.

## Cause

`probeDriver()` at `src/platform/windows/shim-loader-pe.test.ts:75-90` invoked both
candidates with `--version` and required exit 0 plus non-empty stdout. `cl` has no
`--version` flag. MSVC treats it as a filename (`D9002`) and, with no source file,
ends `D8003` at exit 2. A perfectly good `cl`, proven on PATH by
`ilammy/msvc-dev-cmd@v1` at `.github/workflows/ci.yml:344`, was therefore rejected
and the test fell through to a second-best compiler.

Two things made the fall-through fragile:

- The probe spawned the absolute path from `Bun.which`, but `windowsCompileCommand()`
  (`src/platform/windows/shim-loader.ts:90-109`) returns bare `"clang"`. Windows may
  resolve a bare name to a different shim than the path the probe proved runnable.
- On the previous green `main` run (`46270137164`, job `141368977592`) the same
  warning appeared and the same clang compile passed in 4561.67 ms — only ~440 ms
  under the 5000 ms test budget. The red run spent 5205.95 ms and the compile never
  started. The probe fault is deterministic; the clang spawn/timeout is an
  intermittent runner-environment failure, not a code change in this PR.

## PR #130 is not the cause

`git log --oneline main..HEAD` and `git diff --stat main...HEAD` on
`fix/occlusion-hold` show 41 files: `src/plugins/testing*`, `src/platform/darwin/*`,
`scripts/occlusion/**`, `site/`, docs. No `src/platform/windows/**` file, no
`shim-loader*.ts`, no `.github/workflows/ci.yml` step. The failing test and its
probe are entirely inherited from `main`. The last green `main` run shows the
identical probe warning and a passing PE test, so the warning predates the PR and
the red run is a flake on the runner, not a regression from #130.

## Change

`src/platform/windows/shim-loader-pe.test.ts` only:

- `probeDriver()` probes `cl` with `/Bv`, its real version report. That report ends
  in `D8003`, so acceptance checks the compiler banner in stdout+stderr with a
  non-null exit code, not exit 0. `clang --version` keeps the exit-0 rule.
- The probe returns the resolved path and the compile sets `command[0]` to it, so
  the binary that runs is the binary that was proved runnable. Shipping flags and
  `windowsCompileCommand()` are unchanged.
- No compiler still throws by name; no skip and no timeout change.

## Verification

`bun check` on the touched file and `bun test src/platform/windows/shim-loader.test.ts`
(hermetic on darwin) are reported by the implementing lane. The real PE proof cannot
run here: macOS cannot dlopen a PE and has no MSVC prompt. The Windows runner must
show no `D8003`/`--version` probe warning (cl accepted), a compile that starts on
the first attempt, and `(pass) a real DLL beside the exe loads through dlopen`
well under 5000 ms.
