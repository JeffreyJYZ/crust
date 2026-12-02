# Brief — find defects in a large uncommitted security batch

> Restored after a worktree rebuild deleted the first copy. The five auditors already ran from their
> dispatch prompts, which carried these rules; this file is the durable version.

Commit `1b626a0` on branch `batch/a` is a squashed landing of ~40 fixes from four rounds of external review.
Every one was verified first and every lane wrote tests. **That is exactly why this brief exists: the batch is
self-consistent and internally tested, which is the state in which a defect hides.**

Your job is to find what is wrong with it. Not to re-verify the findings it claims to fix — trust that they
were fixed and look for what fixing them broke, what the fix left unreachable, and what the fix got wrong.

Tree: `/Users/jyz/dev/worktrees/crust/batch-a`, detached at `1b626a0`, nothing else touching it.
`rg`/`fd` scoped, no `sed`, no ad-hoc `python3`, no commit, no push, no GUI, no app launch.

## Where to look hardest

1. **A guard in the wrong layer.** A TypeScript check in front of a native call that misbehaves if called
   another way; a C check behind an adapter that already promised success. If the layer that owns the
   resource is not the layer that guards it, the next caller is the exploit.
2. **A fix whose precondition moved.** Read every `realpath`, `lstat`, canonicalise and scope check against
   what the *next* call opens: check-then-use with a different path, a resolved path used for a mutation, a
   validated id used as a different key.
3. **A new refusal with no way out.** A capability deleted without an opt-in, a limit an honest caller can
   reach, a migration that orphans stored data, an error naming nothing actionable.
4. **Identity confusion.** Anything keyed by a label, slot index, shared flag or static handler — and
   anything where a *rejected promise* was mistaken for a *cancelled native operation*.
5. **Complement accidents.** Two fixes that each assume the other's default: allow-all capabilities beside a
   mandatory updater key; a minimal child environment beside tools that need `HOME`.
6. **The new code's own edges** — error paths, cleanup on throw, bounds, malformed config, and every place
   it writes a file, opens a socket or spawns a process.
7. **Tests that assert the wrong thing** — passing because the mock returns success; asserting the refusal
   message rather than the absence of the effect; still passing if the guard were deleted.

## Rules of evidence

- Every claim needs `file:line`, and "this is fine" needs one too.
- Severity is yours: say what an attacker gains, or what an honest user loses.
- Reproduce cheaply in a temp dir where you can; describe where you cannot. Never run the app.
- Say explicitly which areas you did **not** examine. An unexamined area is not a clean one.

## Report

`docs/audit/batch-a/<lane>.md`: a findings table (id | severity | area | file:line | what breaks), one
section per finding with the smallest correct fix, then a "not examined" list.

## Reply

At most 10 lines: findings by severity, the worst in one sentence, what you did not cover.
