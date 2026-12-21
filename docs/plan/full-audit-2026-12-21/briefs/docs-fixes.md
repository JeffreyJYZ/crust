# Fix verified docs audit findings

Repository `/Users/jyz/dev/crust`, branch `fix/audit-2026-12-21`. Read `/Users/jyz/dev/crust/AGENTS.md` first. Working tree already has pending fix-lane edits on other files; touch only the files assigned below. Do not commit or push; the coordinator stages explicit paths and runs the full gate.

Every finding from the audit reports must be verified against source before editing. If a report claim is a false positive, do not edit it and say why in your final message. Use exact report paths under `/Users/jyz/dev/crust/docs/plan/full-audit-2026-12-21/reports/`. Reports and briefs are archives: never edit them. Keep edits minimal, match prose and formatting, no em dash.

Shared rules:
- DO NOT WASTE TURNS: do as much as possible in one turn/response, batch independent calls, chain dependent steps, never yield between them.
- Never run rg/fd/find/grep without an explicit path; never scan from /, ~ or a repo root.
- Never use `sed`; use `read` or `sd`. Never use `grep`/`find`; use `rg`/`fd`. Never use a bare `true` command.
- No background shells. Targeted foreground checks only. Never start a CI watch. Never ask a human.
- Never use `agent-desktop`, move a cursor, synthesize input, or take GUI focus.
- Do not run the full crust gate. Targeted checks are fine; the coordinator runs the full gate.
- One writer per file. Only edit files assigned to your lane.
- No em dash in files, comments or messages; use comma, colon or full stop.

## Lane I: docs batches 1, 2 and 4

Own only:
- `site/app/docs/design/page.mdx`
- `site/app/docs/evidence/page.mdx`
- `site/app/docs/guides/database/page.mdx`
- `site/app/docs/guides/extensions/page.mdx`
- `site/app/docs/guides/find-in-page/page.mdx`
- `site/app/docs/guides/opener-and-os/page.mdx`
- `site/app/docs/guides/performance/page.mdx`

Read `reports/docs-a1.md`, `reports/docs-a2.md` and `reports/docs-a4.md`. Fix every verified concrete mismatch on your files:
- design shim line/file count from source count.
- evidence page old 0.1.x release measurements: make clear what is historical, do not fabricate new measurements.
- database name dot rule.
- extensions barrel `crust/plugin` vs `crust/extension` claim.
- find-in-page `clear` optional label.
- opener-and-os `os.info` missing result fields.
- performance `perf record` app-root accepted layouts.

## Lane J: docs batches 3 and 5

Own only:
- `site/app/docs/guides/lifecycle/page.mdx`
- `site/app/docs/guides/network/page.mdx`
- `site/app/docs/guides/sidecar/page.mdx`
- `site/app/docs/guides/single-instance/page.mdx`
- `site/app/docs/guides/shortcuts/page.mdx`

Read `reports/docs-a3.md` and `reports/docs-a5.md` excluding logging findings (lane K owns logging). Fix every verified concrete mismatch on your files:
- lifecycle Windows/Linux refusal requirement wording.
- network body maximum byte count.
- sidecar missing write/list/kill commands and sidecar-truncated event.
- single-instance activate only recorded pid, and lock directory XDG fallback.
- shortcuts missing backslash key.

## Lane K: logging, updater, typed-ipc and API namespace page

Own only:
- `site/app/docs/guides/logging/page.mdx`
- `site/app/docs/guides/updater/page.mdx`
- `site/app/docs/guides/typed-ipc/page.mdx`
- `site/app/docs/reference/api/page.mdx`

Read `reports/docs-a3.md`, `reports/docs-a6.md` and `reports/docs-a7.md`. Fix every verified concrete mismatch on your files:
- logging: reconcile both findings (records below configured level are dropped before writing, mirror rules for built app vs crust dev, debug/trace require raised level) into one accurate section, not contradictory statements.
- updater `config` answer missing `allowUnsigned`.
- typed-ipc InvokeMap wording.
- API namespace reference page: `app` is always registered; `single-instance` is not a callable namespace; `deep-link` namespace is missing; recount the base and conditional namespace totals from current runtime source. Update page accurately and consistently, following the page's existing table/link style.

## Lane L: parity, errors and scaffold facts

Own only:
- `site/app/docs/reference/parity/page.mdx`
- `site/app/docs/reference/errors/page.mdx`
- `site/app/docs/start/files/page.mdx`

Read `reports/docs-a8.md`. Fix verified mismatches:
- parity summary row counts; verify with `bun run check:parity` in the foreground after editing.
- errors table missing `lock-timeout` code.
- plain scaffold count: the earlier verified `crust init` run in this working tree writes 8 files including `.gitignore` and `.github/workflows/release.yml`; independently verify with a scratch run or template listing before touching. Keep the count truthful; if `start/files/page.mdx` lists files and omits the release workflow, make the list accurate. Do not change 8 to 7 if the eighth file is genuinely written.

## Lane M: website landing follow-up

Same website lane session, own only `site/app/(home)/page.mdx`. The landing page tagline now names macOS, Linux and Windows, but a nearby bullet still says the WebView is the one already on the Mac. Check the landing page for remaining macOS-only platform claims that conflict with supported platforms, and update them accurately and minimally. Do not add Open Graph, sitemap, robots or other optional audit notes. No commit or push.
