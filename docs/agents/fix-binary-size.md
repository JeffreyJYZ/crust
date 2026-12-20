# fix-binary-size (F9), measured facts and traps

Measured 2026-11-18, crust 0.1.26, Bun 1.4.4, M4 Air / macOS 27. Full report: `docs/reviews/next-wave/perf.md`.

- (Historical, Bun 1.4.4) AOT was unreachable on this machine: `/Users/jyz/.bun/bin/bun` and
  `/opt/homebrew/bin/bun` were both `1.4.4+38afee6c8`, and `bun compile --help` exited 1 with
  `error: Script not found "compile"`. The AOT branch fell through to `bun build --compile --trim`,
  and forcing it failed with `bun compile failed (exit 1)`. Superseded: Bun 1.5 makes `bun compile
  --trim` the standard compile path (see fix-aot.md); hello measures 19,503,970 B AOT against
  71,533,266 B JIT-trim.
- Direct measurement (`bun run src/cli/index.ts build --dir <tmp>` + `stat -f '%z'`, with
  `node_modules/crust -> <repo>` symlinked in the temp project): compiled binary 90,381,794 B
  (~86.20 MiB), signed bundle binary 89,856,480 B (~85.68 MiB). The perf lane measured
  90,365,282 B compiled earlier in the day; the ~16 KiB drift is other lanes' source changes.
- Result (historical, Bun 1.4.4): changed nothing. There was no smaller binary available via AOT
  here, and a toolchain swap was out of scope without the user's say-so. The 1.5 migration later
  took the AOT path; this lane's "not available" verdict is its pre-1.5 record.
- `bun run e2e:package` PASS 22/22 with the unchanged tree; the compiled app runs.
- While this wave was in flight, `bun run test` was red from other lanes' intermediate edits
  (F1/F2/F6/F7). None of those failures were in `src/packaging/build.ts` or `scripts/build-standalone.ts`.
- Hand the measured numbers to F5 (`fix-docs-truth`): it owns the stale binary size on the docs site.
