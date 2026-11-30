# Brief — does a release ship the shim built from the tagged source?

Repo: `/Users/jyz/dev/worktrees/crust/merge-main`, branch `fix/occlusion-hold`. Read-only except the two files named at the end.

## Why

A pump fix landed in `src/platform/darwin/shim/50_app.c` on this branch. Locally it was never exercised,
because the loader accepted a prebuilt dylib from 2026-11-29 and never recompiled. The question that decides
whether `0.2.29` carries the fix for real users:

**When a tag is pushed, are the release's native shim assets rebuilt from that tag's source, or are they
reused/copied from something stale?**

## Questions, each with evidence

1. Trace the release path: `.github/workflows/*` (find the release/native jobs) → `scripts/release.ts` →
   `scripts/build-native.ts` and `scripts/build-native/plan.ts` → `scripts/release/native-asset.ts`. Quote the
   lines that decide what gets uploaded as `crust-shim-darwin-*`, `crust-shim-linux-*`, `crust-shim-windows-*`.
2. State plainly: if `50_app.c` changes and a new tag is cut, does the published `darwin-arm64` dylib contain
   that change? Answer yes/no with the line that decides it. If the answer is "yes only because CI has no
   `dist/native` cache", say that, and say what would happen on a runner that did.
3. Consumer risk: an app built with crust `v0.2.29` fetches the shim into `~/.cache/crust/native/v0.2.29/`
   and copies it into `Contents/Frameworks`. Is that path version-scoped, so an upgrade gets a new file?
   Quote the layout. Then say whether any path can hand a **new crust version** an **old** shim — that is the
   only genuinely dangerous case, and it is different from "same version, edited source".
4. The author loop: for someone hacking on `50_app.c` in a checkout, what clears the stale prebuilt? Name the
   one command or step, and say whether any script already does it automatically.
5. `CHANGELOG.md` already has a `## [0.2.29]` section. Read it and say whether it mentions this pump fix; if not,
   add one bullet in the existing style — symptom first, then what changed, no PR number, no line numbers.
   That is the only edit you may make here plus your report.

## Rules

- `rg` not `grep`/`find`, scoped paths. No `sed`, no ad-hoc `python3`.
- Read a file before citing it; quote the deciding line.
- No build, no test run, no GUI. No cache deletion. No commit, no push, no CI watch.
- Write `docs/plan/occlusion-hold/H-release-shim.md`, reply with 6 lines: does a tag rebuild from source, the
  deciding line, the consumer answer, the author-loop answer, and whether you touched CHANGELOG.
