# Brief — re-measure the pump fix against a freshly built shim

Repo: `/Users/jyz/dev/worktrees/crust/merge-main`, branch `fix/occlusion-hold`. One tree, no worktree.

## Why

The pump fix lives in `src/platform/darwin/shim/50_app.c`. An audit just found that the loader accepts the
**first existing dylib** with no content check:

- source-compile (TinyCC) cache keys on `sha256-16` of the audited shim source — that path would rebuild;
- the **prebuilt** cache keys on the release tag only, and `dist/native/libcrust-shim-darwin-arm64.dylib` is
  accepted by existence (`native-resolve.ts:71`, `shim-loader.ts:93`).

Every artefact in `dist/native` and `~/.cache/crust/native/<tag>` predates the `50_app.c` edit
(fix landed 2026-11-30T12:55:32+08:00; all artefacts are from 2026-11-29). So a fresh launch right now loads
the **old** shim, and the local `e2e:occlusion` 42/42 measured the pre-fix behaviour. The number was real,
the conclusion was not.

## What to do

1. Rebuild the native shim from the current source, using the repo's own build path
   (`bun run build:native` or whatever `scripts/build-native.ts` exposes — read `package.json` and
   `scripts/build-native/plan.ts` first). Report the exact command.
2. Prove the new artefact carries the fix, by bytes not by hope: confirm the rebuilt dylib's mtime is now,
   and that the compiled shim services events on the `-1` path. The cheapest honest check is the one the
   authors already used — `scripts/probe-shim-origin.ts` for the route plus a disassembly-free check that
   the fixed sequence is present, or the live test below. Say which you used.
3. Re-run the discriminating tests, and report real numbers:
   - `bun test src/platform/darwin/snapshot-prime-live.test.ts`
   - `bun run e2e:occlusion`
   For `snapshot-prime-live`, the interesting question is whether the unprimed control **now settles** where
   it previously stalled — that is the fix being active. If it still stalls, the stale shim is still loading
   and the audit's precedence claim needs re-reading; say so rather than declaring success.
4. Report what a **fresh launch of an installed app** would load after this rebuild, and what it would have
   loaded before.
5. Do not delete any cache directory. If a stale cache entry genuinely blocks the proof, report its path and
   the command that would clear it, and stop there — that is the owner's call.

## Rules

- `rg` not `grep`/`find`, scoped paths. No `sed`, no ad-hoc `python3`. `bun fmt` on your own paths only.
- Builds and test runs go in the foreground and are awaited inside the same call.
- Any GUI launch goes through `probe-run -c`, never fronted, 15 s budget, and the probe kills its own child.
  Count processes before and after; a leak is a defect.
- Own `dist/native/**` (build output) and your report. Do not edit `src/`, docs or `CHANGELOG.md`.
- No commit, no push, no CI watch.
- Write `docs/plan/occlusion-hold/G-remeasure.md`, reply with 7 lines: the build command, the artefact mtime,
  the control's verdict before/after, the e2e numbers, and what a fresh launch now loads.
