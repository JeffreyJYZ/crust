# Brief — verify the data finding, the test gaps, and the "already fixed" claims (7, 9, plus claims)

Repo `/Users/jyz/dev/crust`, branch `main`, one tree, no worktree. Read-only audit: you change no source
file, commit nothing, and write exactly one file — `docs/reviews/security-wave3/verify-data.md`.

Source review under test: `docs/reviews/security-wave3/00-findings.md`. This lane covers finding 7, finding 9
and the section titled "Things checked that are already fixed". Both directions matter: a review that
repeats a fixed bug is worse than one that misses a bug, because it sends people to re-edit working code.

## 7 — download history grows without a limit

Claim: `downloads.ts` inserts every download into `entries` (completed, failed and cancelled), never deletes
or prunes, and `downloads.list()` returns the whole map.

Quote the insert and the list. Then establish the real growth bound: per-entry size, whether a finished entry
holds bytes, a path, or a handle; whether anything clears `entries` on window close, app quit, or plugin
dispose; and what the page gets back from `list()` — the map by reference, a copy, a summary. A map of 10 000
`{id, url, path, state}` rows is a different finding from 10 000 retained file handles or buffers, so say
which one it is.

Then check the neighbouring surfaces you can see cheaply, because the same shape may exist twice: does
`downloads` also keep completed bytes on disk that nothing removes, and does any other native plugin keep an
unbounded array (name only what you can quote).

## 9 — the test gaps

The review says: shell tests cover ordinary termination but not a child that ignores SIGTERM; no test for a
descendant keeping the pipes open; sidecar tests cover ordinary output/exit but not descendants or unbounded
output; downloads tests cover completion and cancellation but not pruning.

For each of the four, name the test file and either quote the test that covers it — in which case the
review is wrong about that gap — or state the absence from the file's test names. Grep the test directory,
not just the one file: a suite split across `src/plugins/shell.test.ts` and `src/plugins/shell-*.test.ts`
makes a "no test" claim wrong.

## The "already fixed" section — re-check it, do not trust it

For each claim below, quote the code that implements it, or report it as **wrong**:

- `build.assets` and `app.icon` reject paths outside the project.
- CSP validation accounts for `script-src-elem`.
- Duplicate configured window labels are rejected.
- Shell executable and working-directory checks use real paths.
- Child processes are tracked and reaped on shutdown.

This is the section that decides whether the review is trustworthy: it claims to have re-read the tree
instead of repeating old reports. If any of those five is not actually in the code, say so with the line you
read, because the same review's other claims then deserve no benefit of the doubt.

Also check one thing it explicitly declined to call a defect: bridge events are broadcast to all connected
windows. Find where that is decided, quote it, and say whether a per-window broadcast exists as an option —
"intentional" is a design note, not an absence, and the report should name which it is.

## Report shape

`docs/reviews/security-wave3/verify-data.md`:

- A verdict per item: **confirmed** / **confirmed but overstated** / **wrong** / **already fixed**, with the
  `file:line` that decides it.
- A table for the five "already fixed" claims with a column for what you actually read.
- A one-paragraph judgement on the review's overall reliability given those five.

## Rules

- `rg` and `fd`, always scoped to a path; never `grep`/`find`, never a scan from `/` or `~`.
- No `sed`, no ad-hoc `python3`.
- Read the current file before calling anything a defect.
- Do not run the test suite; read it. A test file's contents answer the gap question and a suite run costs
  minutes without adding evidence.
- DO NOT WASTE TURNS: do as much as possible in one turn — batch every independent call, chain dependent
  steps, never yield between them. Write the report early, then refine.
- No commit, no push, no CI watch, no GUI.
- Reply with at most 10 lines: verdict per item and the decisive `file:line`.
