# Windows gate failure on PR #130: diagnosis

## Symptom, first run (job 141630636425)

`crust: shim compiler probe failed — cl: exit 2 ... D9002 : ignoring unknown option '--version' ...
D8003 : missing source filename`, then `error: clang could not start:` and the PE test timed out.

`probeDriver()` invoked `cl --version`, which does not exist. `cl` treats the flag as a filename,
so a perfectly good compiler was rejected and the test fell through to clang. The previous green
`main` run (46270137164, job 141368977592) showed the same warning and a passing PE test, so the
warning predates PR #130; the PR's diff touches no Windows file or workflow step.

## Second run (job 141634232201)

No probe warning: `probeDriver` accepted `cl`, used its absolute path
(`...\MSVC\14.52.37025\bin\HostX64\x64\cl.exe`), then `Bun.spawnSync` returned `exitCode === null`
with empty stderr and the test timed out at 5206.76 ms. Bun killed one dangling process at the
deadline. That shape is a hang, not a failed start. The compile used `stdout: "ignore"` and no
`stdin` policy; `cl` invokes `link.exe` as a grandchild, so the ignored/inherited handles are the
difference from the probe call, which piped both streams and finished. The VS developer variables
(`INCLUDE`, `LIB`, `Path`) were present in the job log, so a missing environment is ruled out.

## Reference

`~/dev/resources/butter-src/src/native/build.ts:139-151` runs `cl.exe` through async `Bun.spawn`,
pipes and drains **both** streams concurrently, then awaits `exited`. Copied here.

## Change

- `src/platform/windows/shim-loader-pe-compile.ts`: probe order is clang then cl (clang passed this
  gate on `main`); each candidate keeps the path `Bun.which` resolved. `runCompile` uses
  `stdin: "ignore"`, `stdout: "pipe"`, `stderr: "pipe"`, Bun's own 30 s `timeout`, a 31 s stream
  deadline for an orphaned `link.exe`, and reports exit code, elapsed time and compiler output.
- `src/platform/windows/shim-loader-pe.test.ts`: tries every validated compiler in order, throws
  by name with all compiler output if none builds, and gives the test a 45 s budget. No skip, no
  weakened assertion.
- `.github/workflows/ci.yml`: a `pwsh` step builds the same two-line C file and `.def` with the
  shipping `cl` argv, printing exit code and output. Next red run carries hard evidence.

## Verification

`bun check` clean; `bun test src/platform/windows/shim-loader.test.ts src/platform/windows/shim-loader-pe.test.ts`
13 pass, 1 skipped on darwin; workflow YAML parses. The real PE proof can only run on Windows.
The next Windows run must show the new `cl exit:` / `cl output:` lines, a `crust: shim compile ok`
line, and `(pass) a real DLL beside the exe loads through dlopen` inside the 45 s budget.
