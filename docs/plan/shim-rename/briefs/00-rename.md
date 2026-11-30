# Brief — rename the numbered darwin shim files, preserving concatenation order

Repo: `/Users/jyz/dev/worktrees/crust/merge-main`, branch off current `main`. One tree, no worktree.

## The rule being enforced

No serial numbers in a source filename: `run-log.css`, never `22-run-log.css`. A number records the order a
file happened to be created and nothing reads it. `src/platform/darwin/shim/` has 65 files and most carry a
numeric prefix.

## The one hard constraint — find it before renaming anything

These `.c` parts are **concatenated into one translation unit**, and the comments say so out loud:

- `117_lifecycle.c:2` — "Concatenated after shim/deeplink.c into one translation unit, so these IMPs attach
  to the CrustDeepLinkDelegate class that part creates".
- `107_navigation_install.c`, `110_navigation_policy.c`, `106_accessibility_*.c`, `98_menu_*.c` have the same
  shape: a unit split across parts for the 200-line cap, where one part declares and the next defines.

So the numeric prefix may be **load-bearing**: if the build sorts filenames, `95_deeplink.c` before
`117_lifecycle.c` is what makes `dl_has` visible to the lifecycle part. Renaming must preserve that order.

1. **Establish how the order is decided.** Read `src/native-source.ts`, `src/platform/darwin/*unit*.ts`,
   `scripts/build-native/**`, and whatever reads the shim directory. Find whether it sorts by filename, is a
   hardcoded list, or comes from an import with `{ type: "text" }`. Quote the deciding line. This is the whole
   answer to whether the prefix can go.
2. **If the order is filename sort**, an explicit ordered list must exist before any rename lands — either a
   manifest file that names the parts in order, or a split so each file is self-contained. Do not fake it by
   keeping numbers.
3. **Prefer self-contained units over a manifest** where the split was only for the line cap: combine the parts
   back into one file when the result fits under 200 lines, since a unit that declares and defines in one file
   needs no ordering at all.
4. **Where a manifest is genuinely needed** (a unit that must stay split), put the order in one place and make
   the build read it, so a rename cannot silently reorder link-critical declarations.

## Names

Drop the number, keep the concept, group by prefix so the directory reads:

```
window.c  window_chrome.c  app_pump.c  menu.c  menu_api.c  clipboard.c  ...
```

Name a part for what it holds, not for its position. Two parts that belong to one unit keep one stem and a
qualifier (`accessibility.c`, `accessibility_page.c`, `accessibility_focus.c`), which reads correctly in any order.

## Scope and proof

- Rename only; do not change behaviour. A byte-diff of the concatenated unit before and after must be identical
  **except** for `#include` lines that name a sibling file.
- The concatenated order after the change must produce the same translation unit as before: capture the built
  `.c` (the build writes one, check `dist/native/.build/`), compare before and after, and say whether they match.
- `bun check`, the darwin tests, `bun run check:lines`, `bun run verify:package` and `bun run e2e:occlusion` all
  pass. A rename touching 65 files is exactly the shape that breaks a text import silently.
- Search every reference to an old filename: `rg "50_app|95_deeplink|117_lifecycle|10_prelude"` across `src/`,
  `scripts/`, `docs/`, `site/` and the test fixtures, and update each. A stale name in a docs page is a separate
  defect but fix it in the same pass.
- Keep `CHANGELOG` untouched: this is an internal rename, not a user-visible change.

## Rules

- `rg` not `grep`/`find`, scoped paths. No `sed`, no ad-hoc `python3`. Use `git mv` so history follows.
- `bun fmt` on your own paths only. Every file ≤200 lines.
- No commit, no push, no CI watch, no GUI launch.
- Write `docs/plan/shim-rename/00-report.md` as you go — the order mechanism you found, the mapping table of
  old name to new, and the concatenated-diff result. Reply with 8 lines: the order mechanism, how many files,
  whether any unit stayed split, the byte-diff verdict, and the gates.
