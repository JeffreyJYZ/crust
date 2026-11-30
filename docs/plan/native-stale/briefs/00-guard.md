# Brief — refuse a stale prebuilt shim instead of silently using it

Repo: `/Users/jyz/dev/worktrees/crust/merge-main`, branch off current `main`. One tree, no worktree.

## The defect, measured today

Editing `src/platform/darwin/shim/50_app.c` and running `crust build` silently used
`dist/native/libcrust-shim-darwin-arm64.dylib` built the day before. A live test then measured the **old**
behaviour (2503 ms stall) and looked like the fix had failed. `bun run build:native` rebuilds it correctly
(71 ms), so nothing is wrong with the build — what is wrong is that a stale override is accepted without a word.

An audit established the facts:

- loader takes the **first existing** dylib with no content check (`native-resolve.ts:71`, `shim-loader.ts:93`);
- the TinyCC source path keys on a `sha256-16` of the audited source (`native-cache.ts`), so it would rebuild;
- `dist/native` and `~/.cache/crust/native/<tag>` are accepted by existence alone;
- published releases are safe (release workflow compiles from the tag), so this is an **author-loop** defect:
  someone hacking on the shim, not a user.

## What to build

A guard that makes a stale override loud. Choose the smallest correct place; do not restructure the loader.

1. **Detect staleness by content, not mtime, if a hash is already at hand.** If the shim sources are already
   hashed for the TinyCC cache, reuse that hash. Otherwise compare the newest shim source mtime against the
   artefact mtime — say which you chose and why in the report. mtime is cheap but can be confused by a
   fresh checkout; a content hash cannot.
2. **Refuse, with a named error.** A `crust build` that would use a `dist/native` artefact older than the
   shim sources must fail with a message naming the file, the source that is newer, and the exact command to
   fix it (`bun run build:native`). Refusing beats warning: a warning scrolls past and produces exactly the
   wrong measurement that cost this session.
3. **Never refuse a shipped or cached-tag artefact for a real user.** A versioned `~/.cache/crust/native/<tag>`
   entry is correct for that tag even if the checkout's sources have since moved, so scope the guard to the
   `dist/native` override only — or, if you also guard the cache, key it on the version and explain why that
   cannot fire for a normal user.
4. **Escape hatch, explicit and documented**: an env var (e.g. `CRUST_ALLOW_STALE_NATIVE=1`) that downgrades
   the refusal to one warning line. Name it in `SKILL.md` and in the error message, so the way out is always
   visible.
5. **Tests, hermetic**: stale artefact → named error naming the fix command; fresh artefact → builds; escape
   hatch → warns and proceeds; a versioned cache entry → never refused. Use a temp dir with fabricated mtimes
   or hashes, not the real `dist/native`.

## Docs

`site/public/SKILL.md` gains the error name and the `bun run build:native` step in the same commit. If the
docs page on native shims exists (`site/app/docs/...`), add one line there too. `CHANGELOG.md` gets one
bullet under an `Unreleased` heading — do **not** invent a `0.2.30` section; the release gate reads the
version from `package.json`.

## Reference

Look at how another project refuses a stale local artefact before inventing a shape — a local clone under
`~/dev` or an upstream repo. Name the project and file in your report. If nothing fits, say so and justify
the shape from crust's own error conventions.

## Rules

- `rg` not `grep`/`find`, scoped paths. No `sed`, no ad-hoc `python3`.
- `bun fmt` on your own paths only. Every file ≤200 lines (`bun run check:lines`).
- Build and test in the foreground, awaited in the same call.
- No GUI launch, no cursor movement, no process left behind.
- No commit, no push, no CI watch. Write `docs/plan/native-stale/00-report.md` and reply with 7 lines:
  the shape chosen, where the guard lives, the error name, the escape hatch, the tests, and the reference used.
