# Brief — bound the download history

Repo `/Users/jyz/dev/crust`, branch `main`, one tree, no worktree. Do not commit, do not push, do not open a
PR, do not launch any GUI or e2e. Edit source and tests only, and write `docs/plan/sec-fix/report-downloads.md`.

## The defect

`src/plugins/downloads.ts:37` inserts every download into `entries`; `:111` and `:83` are the delete and the
list. Nothing prunes, nothing clears on dispose or window close, and `list()` returns the whole map. A
long-running app accumulates one row per download forever.

Separately, and not mentioned by the incoming review: a finished download's file is never removed from disk
(`src/platform/darwin/downloads.ts:44-47`). That is the half that fills a user's drive.

## What to change

1. **Bound the entries map.** Keep at most a fixed number of finished rows (completed, failed, cancelled) and
   drop the oldest first; in-flight rows must never be evicted, because a caller is waiting on them. Put the
   cap in a named constant, not a literal at the call site. `list()` may keep returning everything — the map
   is now bounded — but if a summary form is cheaper for the page, say so rather than inventing a second API.
2. **Do not delete a file the user asked for.** A completed download's file is the product; removing it
   silently is worse than the leak. Delete the partial file when a download is cancelled or fails, and
   nothing else.
3. Check whether the same map or file pattern exists on the other platforms' download adapters and say so in
   the report. Fix only what is genuinely the same defect; do not restructure the adapters.

Keep the public API unchanged. A caller that lists, cancels or awaits a download must see identical
behaviour; the change is about what is retained after the fact.

## Tests

Add tests that fail today:

1. More than the cap of finished downloads leaves exactly the cap, oldest dropped, newest present.
2. A download still in flight is not evicted when the cap is exceeded by finished ones.
3. A cancelled download's partial file is gone from disk; a completed download's file is still there.

`src/plugins/downloads.test.ts` covers completion and cancellation — extend it, do not rewrite it. Name the
test that would have caught each defect.

## Gate

```
bun check
bun test src/plugins/downloads.test.ts
```

Add the platform adapter's test file if you touch it. Format only the files you touched.

## Rules

- `rg`/`fd` scoped to a path; no `sed`, no ad-hoc `python3`.
- One writer per file. You own `src/plugins/downloads.ts`, `src/plugins/downloads.test.ts`, and
  `src/platform/*/downloads.ts`. Another lane owns `src/plugins/window*.ts`, `src/bridge/**`,
  `src/app-windows.ts`; a third owns `src/plugins/shell*` and `src/plugins/sidecar*`. Do not touch theirs.
- No e2e, no GUI, no `probe-run`.
- DO NOT WASTE TURNS: batch every independent call, chain dependent steps, never yield between them. Write
  the report early, then refine it.
- Reply with at most 10 lines: the cap and where it lives, the eviction rule, what happens to files on
  cancel and on completion, the tests added, and the gate results.
