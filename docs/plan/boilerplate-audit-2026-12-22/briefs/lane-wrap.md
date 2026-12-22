# Lane wrap: wrapped app scaffold

Read `/Users/jyz/dev/crust/docs/plan/boilerplate-audit-2026-12-22/briefs/shared.md` first. Follow every rule there.

Own only:
- `templates/wrap/**`
- `site/app/docs/guides/wrap/page.mdx`

Do not edit tests, other templates, other docs, briefs or other reports.

Audit every file in your scope and fix every defect:
1. `templates/wrap/gitignore`: add `.crust/` in the same order as the other templates (`node_modules/`, `dist/`, `*.app`, `.crust/`, `.DS_Store`).
2. Add `templates/wrap/.github/workflows/release.yml` with the same content as `templates/default/.github/workflows/release.yml` so every scaffold ships the release workflow. Verify no tokens are needed and that the workflow only calls commands crust has.
3. Audit `templates/wrap/public/app.js`, `notice.js`, `index.html`, `style.css`, `main.ts`, `crust.config.ts`, `package.json` for formatting, readability and consistency: lines <=100 chars, expanded objects, no comment slop, no trailing whitespace, newline at EOF. Keep the chrome's own dark/light design and tokens; it is browser chrome, not the centered card. Fix the `font:` shorthand formatting in `style.css` into readable `font-family`, `font-size`, `line-height` declarations if it improves clarity without changing computed styles. Keep all tokens (`{{origin}}`, `{{url_text}}`, `{{icon_line}}`, `{{browser_tail}}`, `{{capabilities}}`, `{{grant_names}}`, `{{name_text}}`, `{{name_html}}`, `{{package}}`, `{{crust_dep}}`) and the script order comment. Do not change behavior, IDs, keyboard shortcuts, notice timing or security logic.
4. Update `site/app/docs/guides/wrap/page.mdx`: the scaffold file table must list `.github/workflows/release.yml`, and the `.gitignore` row must include `.crust/`. Check any file counts or scaffold descriptions on that page for accuracy after adding the workflow. Keep docs style, no em dash, no unrelated reflow.

Write a concise audit report to `docs/plan/boilerplate-audit-2026-12-22/reports/wrap.md` listing every file audited, defects found, fixes applied, and anything the coordinator must verify. Run targeted foreground checks only; do not run the full gate, do not commit or push. In your final message list changed files and checks run.
