# Full docs, skill and website audit

Audit target is the crust repository at `/Users/jyz/dev/crust` on current `main`. All lanes are read-only against product source: do not edit source, docs, site, workflows, or briefs. Each lane writes exactly one report file under `/Users/jyz/dev/crust/docs/plan/full-audit-2026-12-21/reports/` and returns a concise final message pointing at it.

Goal: find every user-visible documentation, skill or website defect against the current code and current published state, with exact file paths and lines and evidence. Be exhaustive, do not truncate, and separate verified defects from open questions. Do not invent findings, do not report style preferences as defects, and do not propose speculative fixes without stating the concrete mismatch.

Report format for each finding: severity (high/medium/low), location (file:line), claim or expectation, actual code or output with evidence (path:line or command), impact, suggested concrete fix. Include a short summary at the top and a verification-coverage note naming what you inspected and what you could not verify. Leave no finding only in chat.

Shared rules:
- DO NOT WASTE TURNS: do as much as possible in one turn/response, batch every independent call, chain dependent steps, never yield between them.
- Never run rg/fd/find/grep without an explicit path; never scan from /, ~ or a repo root.
- Never use `sed`; use `read` or `sd`. Never use `grep`/`find`; use `rg`/`fd`. Never use a bare `true` command.
- No background shells of any kind; run targeted foreground checks only. Never start a CI watch. Never ask a human.
- Never use `agent-desktop`, move a cursor, synthesize input, or take GUI focus.
- Do not run the full crust gate. Targeted checks are fine; the coordinator runs the full gate.
- No em dash in files, commits, PR text, report text or comments; use comma, colon or full stop.
- One writer per file. Only write your assigned report file. Read `AGENTS.md` first.

## Lane 1: docs audit

Scope: every page under `site/app/docs/**` plus `README.md`. Treat `site/public/SKILL.md` as lane 2's scope, but report a docs-page cross-reference there only if the docs page itself is wrong.

Verify against current code and generated interface:
1. Every documented CLI command, flag, exit path and example matches `src/cli/**` and the current help output. Check new Bun 1.5 era commands and hidden `crust runtime`, `crust build --no-aot`, and compile flags.
2. Every documented config key, default, type and permission matches `src/config/**` and runtime behavior. Check `crust.config.ts` examples compile against current types.
3. Every documented plugin factory, event, config field and bridge call matches `src/plugins/**` and public exports.
4. Every platform claim (macOS, Linux, Windows, WebView, GTK3/WebKitGTK, signing, fullscreen, screen capture, accessibility) matches current code and limits.
5. Every version, install command, download link, Homebrew tap command, Bun version, and pinned tag on install/frontend/other pages matches current release `0.2.64` or is deliberately version-neutral. Flag stale hardcoded version strings and stale claims about the Homebrew formula.
6. Every internal link, anchor, frontmatter/nav route, and code block syntax is valid and points at an existing page or code path. Check claims that contradict current `CHANGELOG.md`, `AGENTS.md`, or release workflow where relevant.
7. Missing documentation for any user-facing feature added recently that has a public CLI, config key, plugin export, or platform behavior.

Write `/Users/jyz/dev/crust/docs/plan/full-audit-2026-12-21/reports/docs.md`.

## Lane 2: skill audit

Scope: `site/public/SKILL.md`, any other checked-in skill source such as `SKILL.md` or skill templates found under explicit repository paths, and the skill verification scripts under `scripts/`.

Verify:
1. SKILL.md command table, verbs, flags, examples, config keys, plugin names, error shapes and workflow guidance match current code and `bun run skill:check` expectations. Run targeted `bun run skill:check` if sensible and report its result.
2. The skill reflects current Bun 1.5 / v0.2.64 behavior, including `--no-aot`, standalone runtime behavior, trimming, and new commands/config introduced recently; flag stale pins and missing commands.
3. Every skill example is runnable or at least type-valid against current exports and command parser; flag dead API names, wrong import paths, wrong defaults, and contradictory safety/activation claims.
4. Skill packaging and discovery path expectations match `package.json` files list, build scripts, and docs install instructions. Flag anything that would be missing from a published package or copied into a scaffolded app.
5. Compare SKILL.md against the docs pages for contradictions, especially bridge capability deny-by-default, testing activation, capture, shell, fs scope, permissions and plugin mounting.

Write `/Users/jyz/dev/crust/docs/plan/full-audit-2026-12-21/reports/skill.md`.

## Lane 3: website audit

Scope: everything under `site/` outside `site/app/docs/**` and `site/public/SKILL.md` (which belong to lanes 1 and 2), including landing, guides, reference, blog or other routes, shared layout/components/styles, metadata, navigation, public assets and site scripts. Also inspect site docs navigation generated from the docs routes for broken or orphan links.

Verify:
1. Every route builds and renders; every internal and external link, anchor, static asset, font, image, badge, download URL and canonical/OG metadata points at a real target. Run targeted site build or link checks in the foreground if needed; report commands and output.
2. Every claim about crust features, platform support, installation, pricing/licensing, version numbers, Homebrew/Linuxbrew/Scoop, screenshots, code examples and performance matches current code/README/docs/release state. Flag stale version pins including current v0.2.64 pins that disagree with the release.
3. Site navigation, layout and shared components are consistent across pages; flag missing `jyz.land` backlink, broken theme/dark-mode handling, inaccessible controls, layout defects visible from source/styles, missing page metadata, dead routes, duplicate titles, and broken markdown/MDX syntax.
4. Site public assets and scripts under `site/public` or site source match what routes reference; flag missing files or wrong paths.
5. Any user-facing contradiction between the website and docs/skill; report only findings whose evidence is in website source or targeted output.

Write `/Users/jyz/dev/crust/docs/plan/full-audit-2026-12-21/reports/website.md`.
