# Lane: scaffold main.ts and config cleanup

Repo: `/Users/jyz/dev/crust`, branch `fix/scaffold-followups`. Load the crust skill first if available.

DO NOT WASTE TURNS: do as much as possible in one turn/response - batch every independent call, chain dependent steps, never yield between them.
Search rule: never run rg/fd/find/grep without an explicit path; never scan from /, ~ or a repo root.
No background shells. No GUI or focus launches. Do not run the full gate; run targeted tests only.
Use `bun`, never npm. Never use blocked commands (`grep`, `find`, `sed`, `du`, shell `read`, `|| true`). Use `rg`/`fd`/read tool instead.
Tabs, 4 wide, line length <=100, files <=200 lines, no em dashes.

## Problems to fix

1. `templates/*/main.ts` and the shipped example entries use `process.exit(1)`. Generated apps do not include `@types/node` (and should not), so `Cannot find name 'process'` appears in TypeScript checks (`templates/solid` includes `main.ts` in tsconfig). Remove every `process` use from these entries without adding `@types/node` or `@types/bun`.
   - Keep the entry inside `main()` with no top-level await.
   - Failure must still exit non-zero. Using `void main();` is acceptable if Bun's unhandled rejection prints the error and exits 1; verify with a quick foreground `bun -e` or temp file and remove the temp file.
2. Normalize the stylized padded console logs. A normal programmer would not write `"  window    open"` or `"  greet     ... (page call answered)"`. Use exactly these plain messages:
   - templates with a `greet` command: `console.log(`greet: ${answer}`);` (no padding, no parenthetical)
   - ready handler: `console.log("window open");` (add a ready handler to `templates/next/main.ts` so all templates show it, unless that changes behavior unexpectedly; if it does, report why)
   - window-all-closed handler: `console.log("window closed; quitting");`
   - `examples/hello/main.ts`: plugin handler `console.log(`plugin: ${answer}`);`, greet `console.log(`greet: ${answer}`);`, ready `console.log("window open");`, closed `console.log("window closed; quitting");`
   - `examples/vite/src/main.ts`: greet `console.log(`greet: ${answer}`);`
3. Make the scaffold `security` block understandable. All templates currently repeat `capabilities: [{ name: "app", actions: ["app:greet"] }]` and `grants: { main: ["app"] }`; only `templates/default` has a vague comment. In every template `crust.config.ts` (including `templates/wrap/crust.config.ts`, without changing its tokens or generated logic) add/update a concise comment that explains capabilities deny by default, this grant lets the main window call only `app:greet`, and a new page command needs its action added there (or the broad `app:invoke` alias). Keep the actual security objects unchanged.

## Files you own

- `templates/default/main.ts`, `templates/react/main.ts`, `templates/next/main.ts`, `templates/svelte/main.ts`, `templates/vue/main.ts`, `templates/solid/main.ts`, `templates/wrap/main.ts`
- `templates/*/crust.config.ts` (comments only)
- `examples/hello/main.ts`, `examples/vite/src/main.ts`
- tests/scripts that match the old log text or process exit: `scripts/release/template-frameworks.test.ts`, `scripts/release/template-security.test.ts` if affected, `scripts/e2e.ts`, `scripts/e2e-dev.ts`, `scripts/first-run.ts`, `scripts/dev-binary/**`, `scripts/dev-react/**`, and any other script/test that definitely fails on the new exact messages (search explicitly and update only real matches).
- `docs/plan/scaffold-followups-2026-12-31/reports/template-cleanup.md` (your report)

Do not touch `src/cli/**`, `templates/*/.github/**`, `templates/workflows/**`, `site/public/SKILL.md`, or `site/app/docs/**` (other lanes own them). If a test outside your files fails only because of an old log string, report the exact file and line instead of editing it.

## Verification

- `rg` for `process\.` in `templates/*/main.ts` and the two examples returns no matches.
- Run `scripts/release/template-frameworks.test.ts`, `scripts/release/template-security.test.ts` and any touched tests directly with `bun test`; report results.
- Confirm generated templates still have no `process` requirement and no top-level await.
- Write a concise report with commands run and results.
