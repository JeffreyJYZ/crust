# Brief — does the compiled shim cache invalidate when the C source changes?

Diagnosis first. Read-only unless step 4 says otherwise.

## Why this is urgent

A pump fix just landed in `src/platform/darwin/shim/50_app.c`. On CI the behaviour changed as expected
(a never-composited window now settles an eval). On the owner's Mac the same test still stalled for
2503 ms in one lane's run, which is the **old** behaviour.

If the local run used a cached compiled shim built from the previous `50_app.c`, then:

- the fix is not proven locally, and the e2e numbers measured locally describe the old shim;
- worse, an installed app may keep running a stale shim after an upgrade, which would mean users never
  receive this fix.

Both are release blockers. Answer plainly which is true.

## Questions, each with evidence

1. **Where does the compiled shim live, and what keys the cache?** Read `src/native-cache.ts`,
   `src/native-source.ts`, and whatever compiles at launch (`src/platform/darwin/shim-loader.ts`,
   the TinyCC path). Quote the cache path layout and the exact key: a content hash of the sources, a
   version tag, a mtime, or nothing. If the key is a version tag only, say so — that is the bug.
2. **Does a source change invalidate it?** Prove it, do not reason it: find the cache entries on this
   machine (`ls -1 --sort=date` on the real dirs, and `stat` their mtimes), locate the compiled artefact,
   and determine whether it predates the last edit of `50_app.c`. Compare `git log -1 --format=%cI -- src/platform/darwin/shim/50_app.c`
   against the artefact's mtime. State which shim a fresh launch right now would load.
3. **Can a stale shim survive an upgrade?** If the path embeds the crust version, an upgrade gets a new
   dir and is safe — say so with the evidence. If it does not, a user upgrading in place keeps the old
   shim until something else clears it; name what clears it and whether any code does that.
4. **Only if the answer is "stale shim can be loaded":** propose the smallest correct fix — a content
   hash of the shim sources in the cache key is likely it — and say exactly which file owns that key. Do
   not implement it in this pass; write the proposal with `file:line`.

## Rules

- `rg` never `grep`/`find`; scoped paths. `fd` for paths. No `sed`, no ad-hoc `python3`.
- Do not delete a cache directory. That is the owner's call; report the path and the verdict instead.
- No GUI launch. Nothing that takes the screen. No `probe-run` needed.
- No commit, no push, no CI watch.
- Write `/private/var/folders/mv/nj8xwzr10psf34t9m8dsxhwc0000gn/T/opencode/perch-pump/shim-cache.md`,
  then reply with 6 lines: the key, whether a source edit invalidates it, what a fresh launch would load
  right now, and whether an upgrade can leave a stale shim.
