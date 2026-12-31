# workflow-optin report

Implemented opt-in GitHub release workflow.

Changes:
- Removed `.github/` from all seven templates; canonical file at `templates/workflows/release.yml`.
- Added `--github` init flag (init-only, refused elsewhere) writing the workflow.
- Added `crust workflow [dir]` command (positional/--dir, refuses both, refuses overwrite, creates parents, prints created path).
- Shared helper `writeWorkflow` in `src/cli/workflow.ts`.
- Updated `src/cli/commands.ts`, `argv.ts`, `help.ts`, `index.ts`, SKILL.md, init counts unaffected (hidden files not globbed).

Verification:
- Split `src/cli/argv.ts` into `src/cli/argv-validate.ts` to satisfy the 200-line cap.
- `bun test src/cli/init.test.ts src/cli/release-scaffold.test.ts src/cli/assets.test.ts src/cli/cli-contract.test.ts` -> 77 pass, 0 fail.
- `bun run skill:check` -> PASS.
- `bun check` -> no type errors.
- Manual `crust workflow` wrote file and refused overwrite.