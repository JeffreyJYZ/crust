# Brief — verify a security review against the tree, wave 4

Read this whole file once. Then read the numbered findings assigned to you in
`docs/reviews/security-wave4/00-findings.md`. That document is an unverified paste: it contains its own
retraction (finding 7) and its own severity corrections (finding 1, and the note after 33). Treat every
claim, including its self-corrections, as unproven until you read the code.

Working tree: `/Users/jyz/dev/worktrees/crust/merge-main`, on `main` at `eef278f`. Do not switch branches,
do not commit, do not push, no GUI, no e2e, no process spawns beyond the test runner. You write exactly one
file — the report named in your prompt.

## What a verdict means

Every finding gets exactly one:

- **confirmed** — the code does what the finding says, and the stated precondition is reachable.
- **confirmed but overstated** — the mechanism is real, the consequence or severity is not.
- **wrong** — the code does not do what is claimed, or the claim depends on a state the code cannot reach.
- **already fixed** — it was true and is no longer.
- **unprovable here** — needs a platform or a runtime this machine cannot exercise; say exactly what would
  settle it.

A finding that names a severity must also get your severity, so a downgrade is visible rather than
inherited. Never restate the author's severity as your own without deciding it.

## Evidence rules

- Quote `file:line` for every claim, positive or negative. "This is fine" needs a line too.
- Read the current file before judging. Several findings describe paths that changed in `0.2.32` today; a
  finding quoting yesterday's behaviour is **already fixed**, not confirmed.
- Check reachability, not just existence. A defect behind a deny-by-default grant, or reachable only from a
  page that already holds a stronger grant, is a different finding from one any page can hit. Say which.
- Check the tests. If a test asserts the opposite of a claim, quote it. If a test passes for the wrong reason,
  say so.
- Do not run anything that launches an app, moves a cursor or leaves a process behind. Reasoning from source
  is expected; say that is what you did.
- If a claim needs a platform this machine is not (Windows, Linux), say **unprovable here** and name the exact
  check the platform CI would have to run. Do not guess from a shared layer.

## Report shape

Your report file:

```
# Verify — <cluster>
Verdict table: finding | verdict | severity (yours) | decisive file:line | one-line reason
Per finding, a short section: what the code does, what that means, smallest correct fix,
and whether it needs a test that does not exist today.
```

Keep it dense. A reader should be able to fix from your report without re-deriving anything.

## House rules

- `rg` and `fd`, always scoped to a path; never `grep`/`find`, never a scan from `/` or `~`.
- No `sed`, no ad-hoc `python3`.
- `bun check <files>` only if you need a type answer; do not run the full suite to verify a source claim.
- DO NOT WASTE TURNS: batch every independent call, chain dependent steps, never yield between them. Write
  the report early, then refine it.
- Reply with at most 8 lines: counts per verdict, the decisive line for anything high, and anything you could
  not settle.
