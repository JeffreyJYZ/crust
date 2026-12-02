# Brief — fix the verified wave-4 findings

Read this once. Your prompt names your cluster and the findings you own; each finding's verified mechanism,
decisive `file:line` and suggested smallest fix is in the matching `verify-*.md` beside this file. Where that
report and this brief disagree, this brief wins, because some findings need a decision rather than a patch.

Tree: `/Users/jyz/dev/worktrees/crust/merge-main`, `main` at `eef278f`. One tree, no extra worktree.

## Rules that are not negotiable

- **Do not commit, push, tag, open a PR, run a GUI, run e2e, or spawn a long-lived process.** A lane reports;
  the coordinator gates and lands.
- **Stay inside your file list.** Six lanes share this tree. If a correct fix needs a file another lane owns,
  write the requirement in your report and stop — do not reach across.
- `rg`/`fd` scoped to a path; no `sed`, no ad-hoc `python3`; `sd` or `edit` for text changes.
- **Every behavioural fix needs a test that fails today.** Name the test and say what it asserts. A fix with
  no failing-first test is a claim, not a fix.
- Do not weaken an existing test to make your change pass. If a test encodes the old behaviour on purpose,
  say so explicitly and say why the behaviour had to change.
- `bun fmt` only with explicit file paths; never a tree-wide format.
- Files stay at or under 200 lines; split by responsibility, never by trimming a comment that records why.

## Compatibility

These are shipped releases. A fix that changes observable behaviour must:

1. keep the old form working where it can,
2. be stated in your report as a behaviour change with the exact config or call that now behaves differently,
3. be listed for the changelog.

Prefer a new opt-in config key over a silent default change, except where the default is the vulnerability.

## Gate for every lane

```
bun check <the files you touched>
bun test <your touched files plus their test files>
bun run check:lines
```

Paste the last line of each into the report. If a test reddens in a file you do not own, say so and move on;
do not fix another lane's file.

## Report

One file per lane, `docs/plan/security-wave4/report-<cluster>.md`:

- Finding → what you changed → the test that now proves it → anything you deliberately did not change.
- A "behaviour changes" section, one bullet per observable change.
- A "not fixed, needs a decision" section, empty if nothing.
- The three gate lines.

Reply with at most 10 lines: findings fixed, findings deferred, behaviour changes, gate results.
