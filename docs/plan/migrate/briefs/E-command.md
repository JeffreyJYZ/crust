# Lane E: the `crust migrate --check` command

Read `AGENTS.md` at the repo root. Then run `skill crust` once.

## Job

Wire the scanner into a real command that prints the migration report. Nothing here rewrites a target project. `--check` reads and prints, that is all.

## You own these files

- `src/cli/migrate/index.ts`
- `src/cli/migrate/report.ts`
- their `*.test.ts`
- the command rows in `src/cli/commands.ts` and `src/cli/cli-contract-rows.ts`
- the command table line in `site/public/SKILL.md`, only what `bun run skill:check` demands

## Do not touch these, another lane is measuring them right now

- `src/cli/migrate/scan.ts`
- `src/cli/migrate/project.ts`
- `src/cli/migrate/rules.ts`
- `src/cli/migrate/support.ts`
- `src/cli/migrate/fixtures/**`

If one of them needs a change to make the report work, report it and stop instead of editing.

## Usage

```
crust migrate --check [dir]      default dir is .
crust migrate --check --json     machine-readable, for the migrator later
```

## Output

Text shape, one finding per line, newest file order is fine as long as it is stable:

```
crust migrate --check ~/dev/app
electron        yes    main = src/main/index.ts
findings        map 12   shim 3   rewrite 1
platform        darwin, 2 findings map to a command this platform lacks

src/main/index.ts:42   shim     webContents.printToPDF   no equivalent, needs a shim
src/main/index.ts:88   map      ipcMain.handle          app.command, darwin/win/linux
src/main/index.ts:91   map      menu.setAppMenu         menu.setAppMenu, darwin only
```

Rules for the report:

- Every `map` line names its crust target and the platforms where that target is real, using `supports()` and `commandSupport()` from `support.ts`. Never print a target as usable on a platform where it is `none`.
- A `map` whose target is not real on the current platform is still shown, but its platform column says so and the `platform` summary line counts it. This is the single most important honesty rule in the command.
- `refused` and `not-electron` print the reason and exit 1 through `fail("migrate", reason)`. A scan that ran exits 0.
- `--json` prints the `ScanResult` plus, per finding, the resolved support. Stable key order.

## Tests

- one report per verdict, asserting the exact line
- the `darwin only` and `not on win32` columns
- refusal and not-electron both exit 1 with the reason
- `--json` parses and carries support per finding
- the target directory is unchanged after a run: assert file contents and mtimes before and after

## Gates

`bun check`, `bun test src/cli/migrate`, `bun run skill:check`, `bun run check:lines`, `bun run test`. At or under 200 lines per file.

## Rules that bite here

- `rg`, never `grep`. `fd`, never `find`. Explicit paths only.
- Never launch a GUI app, never move the cursor, never `open -a`.
- One tree, no worktree.
- Report every factual error you find in this brief.

DO NOT WASTE TURNS: batch every independent call in one turn, chain dependent steps, never yield between them.
