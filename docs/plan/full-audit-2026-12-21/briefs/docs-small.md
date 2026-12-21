# Docs audit, nine-page batches

Repository `/Users/jyz/dev/crust` on branch `fix/audit-2026-12-21`. Every lane is read-only against product source, docs and site; each lane writes only its assigned report file under `/Users/jyz/dev/crust/docs/plan/full-audit-2026-12-21/reports/`. Reports and briefs are archives: do not edit an existing report or brief. Read `/Users/jyz/dev/crust/AGENTS.md` first.

Goal: audit the assigned nine docs files for concrete factual mismatches against current code, stale commands, wrong config keys/defaults, wrong platform claims, broken cross-references, contradictions with other inspected pages, and stale version strings for current release `0.2.64`. Verify claims against source or live CLI help where needed. Write the report file early and update it incrementally as you inspect; never wait until all nine are read before creating the file. The report is the deliverable.

Every finding needs severity, file:line, claim or expectation, actual evidence (path:line or command), impact and suggested fix. Include a coverage list naming every assigned file and whether it was inspected, plus what could not be verified. Do not report style preferences. Do not leave findings only in chat.

Shared rules:
- DO NOT WASTE TURNS: do as much as possible in one turn/response, batch independent calls, chain dependent steps, never yield between them.
- Never run rg/fd/find/grep without an explicit path; never scan from /, ~ or a repo root.
- Never use `sed`; use `read` or `sd`. Never use `grep`/`find`; use `rg`/`fd`. Never use a bare `true` command.
- No background shells. Targeted foreground checks only. Never start a CI watch. Never ask a human.
- Never use `agent-desktop`, move a cursor, synthesize input, or take GUI focus.
- Do not run the full crust gate. Targeted checks are fine; the coordinator runs the full gate.
- No em dash in files, report text or comments; use comma, colon or full stop.
- One writer per file. Do not edit source, docs, site, workflows, or briefs.
- Inspect the current working tree; some assigned pages have pending audit fixes. Note `site/app/docs/guides/logging/page.mdx` has a known contradictory mirror-default defect and tells the reader to read source; verify its exact lines.

## Lane 1: report `docs-a1.md`

Files:
site/app/docs/design/page.mdx
site/app/docs/docs.css
site/app/docs/evidence/page.mdx
site/app/docs/guides/accessibility/page.mdx
site/app/docs/guides/activation/page.mdx
site/app/docs/guides/autostart/page.mdx
site/app/docs/guides/browser/page.mdx
site/app/docs/guides/clipboard/page.mdx
site/app/docs/guides/crash-reports/page.mdx

## Lane 2: report `docs-a2.md`

Files:
site/app/docs/guides/database/page.mdx
site/app/docs/guides/dev/page.mdx
site/app/docs/guides/dialogs/page.mdx
site/app/docs/guides/dock/page.mdx
site/app/docs/guides/downloads/page.mdx
site/app/docs/guides/extensions/page.mdx
site/app/docs/guides/files/page.mdx
site/app/docs/guides/find-in-page/page.mdx
site/app/docs/guides/frontend/page.mdx

## Lane 3: report `docs-a3.md`

Files:
site/app/docs/guides/i18n/page.mdx
site/app/docs/guides/keychain/page.mdx
site/app/docs/guides/lifecycle/page.mdx
site/app/docs/guides/logging/page.mdx
site/app/docs/guides/native-extensions/page.mdx
site/app/docs/guides/navigation/page.mdx
site/app/docs/guides/network/page.mdx
site/app/docs/guides/notarize/page.mdx
site/app/docs/guides/notifications/page.mdx

## Lane 4: report `docs-a4.md`

Files:
site/app/docs/guides/opener-and-os/page.mdx
site/app/docs/guides/package-formats/page.mdx
site/app/docs/guides/package/page.mdx
site/app/docs/guides/performance/page.mdx
site/app/docs/guides/permissions/page.mdx
site/app/docs/guides/power/page.mdx
site/app/docs/guides/preview/page.mdx
site/app/docs/guides/pty/page.mdx
site/app/docs/guides/release/page.mdx

## Lane 5: report `docs-a5.md`

Files:
site/app/docs/guides/screen/page.mdx
site/app/docs/guides/shell/page.mdx
site/app/docs/guides/shortcuts/page.mdx
site/app/docs/guides/sidecar/page.mdx
site/app/docs/guides/single-instance/page.mdx
site/app/docs/guides/space/page.mdx
site/app/docs/guides/testing/page.mdx
site/app/docs/guides/theme/page.mdx
site/app/docs/guides/tray/page.mdx

## Lane 6: report `docs-a6.md`

Files:
site/app/docs/guides/typed-ipc/page.mdx
site/app/docs/guides/updater/page.mdx
site/app/docs/guides/window-state/page.mdx
site/app/docs/guides/window/page.mdx
site/app/docs/guides/wrap-site/page.mdx
site/app/docs/guides/wrap/page.mdx
site/app/docs/layout.tsx
site/app/docs/limits/page.mdx
site/app/docs/reference/api-app/page.mdx

## Lane 7: report `docs-a7.md`

Files:
site/app/docs/reference/api-desktop/page.mdx
site/app/docs/reference/api-fs/page.mdx
site/app/docs/reference/api-testing/page.mdx
site/app/docs/reference/api-ui/page.mdx
site/app/docs/reference/api-updater/page.mdx
site/app/docs/reference/api-web/page.mdx
site/app/docs/reference/api-window/page.mdx
site/app/docs/reference/api/page.mdx
site/app/docs/reference/cli/page.mdx

## Lane 8: report `docs-a8.md`

Files:
site/app/docs/reference/config-plugins/page.mdx
site/app/docs/reference/config-rules/page.mdx
site/app/docs/reference/config/page.mdx
site/app/docs/reference/errors/page.mdx
site/app/docs/reference/parity/page.mdx
site/app/docs/reference/platforms/page.mdx
site/app/docs/start/files/page.mdx
site/app/docs/start/first-app/page.mdx
site/app/docs/start/install/page.mdx
