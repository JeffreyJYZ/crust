# Lane integration-docs: scaffold counts, tests and docs samples

Read `/Users/jyz/dev/crust/docs/plan/boilerplate-audit-2026-12-22/briefs/shared.md` first. Follow every rule there.

Own only:
- `scripts/build-standalone.ts`
- `src/cli/init.test.ts`
- `src/cli/assets.test.ts`
- `site/app/docs/start/first-app/page.mdx`
- `site/app/docs/start/files/page.mdx`
- `site/app/docs/guides/frontend/page.mdx`
- `site/public/SKILL.md`
- `README.md`

Do not edit templates, other tests, other docs, briefs or other reports.

Other lanes are adding one visible CSS file to each of React, Next, Svelte, Vue and Solid templates in this shared checkout:
- `templates/react/src/style.css`
- `templates/next/app/globals.css`
- `templates/svelte/src/style.css`
- `templates/vue/src/style.css`
- `templates/solid/src/style.css`

Plain keeps `templates/default/public/style.css`; examples and wrap are handled elsewhere.

Tasks:
1. `scripts/build-standalone.ts` SCAFFOLD_COUNTS: update visible-file counts for the new CSS files: `--next` 9, `--react` 7, `--svelte` 8, `--vue` 8, `--solid` 10, plain `""` 6. Verify the count logic in the script: it counts visible glob files and checks `.gitignore` separately, so the new visible CSS files each add one. Update `src/cli/init.test.ts` COUNTS to the same values and keep the test that reads the literals in `scripts/build-standalone.ts` passing.
2. `src/cli/assets.test.ts`: update the exact `templates/next` asset list to include `app/globals.css` in sorted order between `app/about/page.tsx` and `app/layout.tsx`. Keep other assertions intact.
3. `site/app/docs/start/files/page.mdx`: update every scaffold file list for the new CSS files and accurate counts. Plain stays 8 files. React adds `src/style.css`. Svelte adds `src/style.css`. Vue adds `src/style.css`. Solid's row currently has no file list; replace it with the real sorted list including `.github/workflows/release.yml`, `crust.config.ts`, `main.ts`, `vite.config.ts`, `index.html`, `src/main.tsx`, `src/App.tsx`, `src/crust.d.ts`, `src/style.css`, `package.json`, `.gitignore` (verify actual template files before finalizing). Next adds `app/globals.css`. Keep the table readable and accurate.
4. `site/app/docs/guides/frontend/page.mdx`: update the React file list/count from eight to nine files and include `src/style.css`. Expand the one-line `server: { port: 5173, strictPort: true }` object in the Vite sample to one property per line. Check the rest of the page's boilerplate samples and file claims for accuracy after the template changes; fix concrete mismatches only.
5. Audit `site/app/docs/start/first-app/page.mdx`, `site/app/docs/start/files/page.mdx`, `site/app/docs/guides/frontend/page.mdx`, `site/public/SKILL.md` and `README.md` for boilerplate code samples that violate the repo rule: expand object literals with two or more properties one property per line (for example capability/grants objects in `SKILL.md`), keep code lines <=100 chars, remove stale file counts or claims that conflict with the new template layout. Do not reflow prose or markdown tables unnecessarily; preserve docs style and no em dash. Do not edit `site/app/docs/guides/wrap/page.mdx` (wrap lane owns it).
6. Run targeted foreground checks only: `bun run check:lines`, `bun test src/cli/init.test.ts src/cli/assets.test.ts`, and `bun run skill:check` if useful. Do not run the full gate, do not commit or push. Note that other lanes may still be editing templates while you work, so a full test run could see in-flight files; report only targeted results.

Write a concise audit report to `docs/plan/boilerplate-audit-2026-12-22/reports/integration-docs.md` listing every file audited, defects found, fixes applied, and anything the coordinator must verify. In your final message list changed files and checks run.
