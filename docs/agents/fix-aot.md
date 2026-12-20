# fix-aot

## Bun 1.5 reality (current tree)

- Crust compiles with `bun compile --trim --aot-allow-code-from-disk --compile-autoload-dotenv`.
  `bun compile` is the AOT standard (`--aot` implicit; `bun build --compile --aot` is the old
  spelling of the same thing). `--no-aot` is the escape hatch: it drops the disk flag, skips the
  type gate, and is the only `--target` shape, because `bun compile` is host-only.
- `--bytecode` is removed: AOT subsumes its win (crust app binary 66,761,314 B AOT against
  77,345,490 B bytecode; capability probe 13.7 ms against 26.7 ms, bun 1.5.0 darwin-arm64).
- `--trim` is real under compile (hello 139,496,658 → 71,533,266 B JIT, 53,271,010 → 19,503,970 B
  AOT). The 1.4-era "trim strips nothing" claim is dead.
- `--aot-allow-code-from-disk` is mandatory for crust's own binary: computed and disk-time
  `import()` (config load, extension load) fail inside AOT without it (+0.5% size). It is the
  safe default for user apps.
- `--compile-autoload-dotenv` preserves the 1.4 `.env` autoload that AOT otherwise turns off.
- `bun compile` type-checks the whole graph and fails the build on type errors; `--no-aot` skips
  that gate. `bun check --aot <entry>` gives a pre-compile verdict.
- Toolchain gate: bun >= 1.5.0. `src/packaging/aot.ts` probes `bun compile --trim`; 1.4.x answers
  `Script not found compile` (exit 1), and the gate names the minimum version in its error.
- Where it lives: `src/packaging/build-compile.ts` (`compileTo`, app builds, single attempt, no
  TLA retry), `src/packaging/build.ts` (bundle assembly), `scripts/build-standalone.ts` (crust's
  own binary, refuses a non-host `--target` before bun does). Workflow pins are 1.5.0.
- Measured 2026-12-19 on darwin-arm64; the full command/size/startup matrix is the bun-1.5-upgrade
  lane's `aot-build` report. GUI runtime of an AOT binary was not measured there; the e2e gate owns it.

## Historical: the 1.4.4 lane (2026-11, Bun 1.4.4+38afee6c8)

- `bun build --compile --aot` exit 0, binary runs; `bun build --help` did NOT list `--aot`.
- `bun compile --help` exit 1 ("Script not found compile"), so the AOT branch was dead code here.
- examples/hello: 89,820,386 B with and without `--aot`. Canary's 85.27 → 53.10 MiB was not
  reproducible on stable. Kept flag: free, future toolchains benefit.
- Cross-compile `bun build --compile --aot --target=bun-linux-x64` worked on 1.4.4;
  `--aot-allow-code-from-disk` also accepted. `bun compile` refuses `--target` on 1.5.

## Verification (historical, 1.4.4 tree)

- `bun run check:lines` PASS; `bun run e2e:package` 22/22; `bun run build:standalone` PASS; new
  tests in `aot.test.ts` + `toolchain-pin.test.ts` pass.
- `bun run test` 1780 pass / 1 fail: `src/cli/assets.test.ts:9` expected 9 files in templates/next;
  another lane's untracked `templates/next/.github/workflows/release.yml` added a 10th. Not mine.

## Traps

- `rg -rn` is ripgrep's *replace* flag, not recursive+line numbers; it corrupted one search's output into `n`.
- `bun fmt` re-expands argv arrays past printWidth, so re-check `check:lines` after formatting.
