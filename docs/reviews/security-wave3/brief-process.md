# Brief — verify the process and output findings (2, 4, 5, 6, 8)

Repo `/Users/jyz/dev/crust`, branch `main`, one tree, no worktree. Read-only audit: you change no source
file, commit nothing, and write exactly one file — `docs/reviews/security-wave3/verify-process.md`.

Source review under test: `docs/reviews/security-wave3/00-findings.md`, findings 2, 4, 5, 6, 8. It is
unverified paste. Establish each claim from the current source; do not take its word for any of them.

## 2 — sidecar output has no size cap

Claim: `sidecar-control.ts` streams stdout and stderr straight into bridge events, `sidecar-process.ts`
forwards every chunk with no cap or backpressure, while the shell plugin keeps a bounded line ring.

Quote the emission path and the reader, and state what the actual bound is: a per-chunk cap, a ring, a
dropped-event policy, or nothing. Name the shell plugin's ring with its constant and file:line so the
comparison is measured rather than asserted. Then say what a continuously-writing sidecar actually does to
the bridge and the page — memory, event volume, or nothing observable.

## 4 — `shell.output()` can hang after the direct child exits

Claim: after the child exits, `output()` awaits both stream readers; a background descendant that inherited
stdout/stderr keeps the pipes open, so the readers never see EOF and the promise never resolves, with no
timeout and no cancellation.

Read the implementation (`src/plugins/shell.ts`, `src/plugins/shell-stream.ts` or wherever the readers live)
and quote the await. Then establish whether a deadline, an abort signal, a `destroy()`, or an
already-settled guard exists. Also check the sidecar's equivalent: if the sidecar already solves it, quote
that and say the shell path is the odd one out.

## 5 — `shell.kill()` does not escalate

Claim: it calls `record.child.kill()` once, a child ignoring SIGTERM survives and stays in the registry, while
the sidecar implements grace-then-SIGKILL.

Quote both paths. State what the shell kill does to the registry when the process does not die, and whether
anything later reaps it (shutdown sweep, registry prune, exit handler). If the sidecar's escalation is a real
pattern in this tree, name the function so the fix can reuse it.

## 6 — sidecar readers can stay stuck after exit

Claim: the exit handler removes the process from the registry but does not cancel the stdout/stderr readers.

Quote the exit handler and the reader teardown. Decide whether a descendant holding the pipes leaves a
pending promise, and whether that promise is reachable by the page (a `wait()`/`output()` the caller awaits)
or is internal and garbage-collectable.

## 8 — sidecar binaries can escape the bundle through a symlink

Claim: `resolveSidecar()` checks lexical containment with `existsSync()` and never `realpath()`, so a
writable sidecar directory lets a declared binary be a symlink to an executable outside the bundle.

Quote the resolver, and check what the app-side expectations are: is `realpath` required anywhere else in
that module or its neighbours, and does the shell plugin already do it (the review claims shell does)? Say
plainly what the attacker must already be able to do for this to matter — write inside the app bundle — and
whether that precondition makes it a real finding or a hardening note.

## Report shape

`docs/reviews/security-wave3/verify-process.md`:

- A verdict per finding: **confirmed** / **confirmed but overstated** / **wrong** / **already fixed**, with a
  one-line reason and the `file:line` that decides it.
- One table: finding | verdict | decisive `file:line` | what the code does | smallest fix.
- A closing note on which of the five would actually be reported to a user of this framework, and which are
  hardening notes dressed as defects.

## Rules

- `rg` and `fd`, always scoped to a path; never `grep`/`find`, never a scan from `/` or `~`.
- No `sed`, no ad-hoc `python3`.
- Read the current file before calling anything a defect.
- Never spawn a process to test a hang; a live probe of this is a GUI/process risk and out of scope. Reason
  from the code and say that is what you did.
- DO NOT WASTE TURNS: do as much as possible in one turn — batch every independent call, chain dependent
  steps, never yield between them. Write the report early, then refine.
- No commit, no push, no CI watch, no GUI.
- Reply with at most 10 lines: verdict per finding and the decisive `file:line`.
