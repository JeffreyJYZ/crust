# Brief — verify the bridge-boundary findings (1 and 3)

Repo `/Users/jyz/dev/crust`, branch `main`, one tree, no worktree. Read-only audit: you change no source
file, open no PR, commit nothing, and write exactly one file — `docs/reviews/security-wave3/verify-window.md`.

Source review under test: `docs/reviews/security-wave3/00-findings.md`, findings 1 and 3. It is unverified
paste. Your job is not to agree with it: it is to establish, from the current source, whether each claim
is true, half-true, or wrong, and to say which line proves it.

## Finding 3 — `window.create` may cross the capability boundary

The claim, in five steps: `runtime.ts` records the process token with `setBridgeToken(..., bridge.url)`;
`window-create.ts` reads it with `currentBridgeToken()`; it builds the child document URL from the
page-supplied label and appends that process token; `handler.ts` accepts a process token as a *seed* and
mints a document token bound to the URL's label; capabilities are then granted from that label. Consequence
claimed: a page allowed `window:create` can mint a window labelled with a more privileged label and the new
page inherits that authority.

Establish, quoting file:line for each step:

1. Does `setBridgeToken` exist and is the process token stored where `window-create` can read it? Quote the
   writer and the reader.
2. Does the child document URL actually carry the label **and** the process token? Quote the URL builder.
3. In the handler, is a process token accepted as a seed for minting, and is the resulting document token's
   label taken from the URL rather than from the request body? Quote the branch.
4. Is the label that mints the capability the *same* label the new page is bound to? Read the capability
   resolution (`src/bridge/**` authority/capability files, `src/config/**` if labels map to capability sets)
   and state exactly which string is compared.
5. Is there any existing gate between them — a check that the caller may create *that* label, a labels
   allowlist, a same-label restriction, a per-window capability narrowing? If a gate exists, quote it and the
   review is wrong. If none exists, say so and name where the fix belongs.
6. Check whether this is only reachable from the app's own page or also from a child window it created
   (recursion): does a child page with `window:create` inherit the ability to repeat the trick, and what does
   a child's own process token look like — does `setBridgeToken` run in child context at all?

Then answer the one question that decides severity: **is there a real config where two labels differ in
capability**, or are all labels in practice mounted with the same plugin set, making this a boundary hole with
no exploitable gap today? Quote the config shape that decides it (`window` entries, `nativePlugins`,
capability/label mapping).

## Finding 1 — child processes inherit the bridge credential

Claims: `runtime-host.ts` puts `CRUST_BRIDGE_TOKEN` in the runtime env; `shell.ts` spawns with
`{...process.env, ...plan.env}`; `sidecar-control.ts` spawns sidecars with `process.env`; both return child
output to the page.

For each of the four, quote the line or say it is absent. Then settle the part that decides severity: **can
a page actually read the variable back** — is `printenv`/`env` inside the shell fixture's allowlist, is the
shell plugin's allowlist the shipped default or test-only, and does the token reach the child as an
environment variable that a page can echo, versus something the child cannot print. Name the fixture path and
the shipped default separately; conflating them is how this finding gets overstated.

Also check: is the token value the *process* token or a narrower one; does the sidecar env path differ from
the shell env path; and is there any scrub step (`delete env.CRUST_BRIDGE_TOKEN`) already in place.

## Report shape

`docs/reviews/security-wave3/verify-window.md`:

- One verdict per finding, chosen from **confirmed** / **confirmed but overstated** / **wrong** /
  **already fixed**, with a one-line reason.
- A claim-by-claim table: claim | verdict | `file:line` | what the code actually does.
- Severity you would assign and why, including whether a reachable config with differing capability exists.
- The smallest correct fix, named against the function that must change. No patch, no file other than your
  report.

## Rules

- `rg` and `fd`, always scoped to a path; never `grep`/`find`, never a scan from `/` or `~`.
- No `sed`, no ad-hoc `python3`.
- Read the current file before calling anything a defect: several earlier reviews describe these paths, and
  a line may already have changed.
- Do not ask the owner anything; if a question is unanswerable from the tree, say so in the report.
- DO NOT WASTE TURNS: do as much as possible in one turn — batch every independent call, chain dependent
  steps, never yield between them. Write the report file early, then refine it.
- No commit, no push, no CI watch, no GUI, no process spawns.
- Reply with at most 10 lines: verdict per finding, the decisive `file:line`, and the fix target.
