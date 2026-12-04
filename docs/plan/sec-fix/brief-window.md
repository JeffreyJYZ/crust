# Brief — close the `window.create` capability boundary

Repo `/Users/jyz/dev/crust`, branch `main`, one tree, no worktree. Do not commit, do not push, do not open
a PR, do not run any GUI or e2e. Edit source and tests only, and write `docs/plan/sec-fix/report-window.md`.

Verification already established the defect with lines; you do not need to re-derive it, but read each file
before editing it.

## The defect

A page calls `window.create({ label })`. `src/plugins/window-create.ts:83` reads `currentBridgeToken()` —
the **process seed** — and `:90-95` writes the page-supplied label into the child URL via
`withForcedWindowLabel`, then appends the seed with `withToken`. The child is a top-level navigation with no
`Origin`, so `src/bridge/server/handler.ts:63-64` mints a document token whose label is read from the URL
(`document-tokens.ts:43-49`), and `src/bridge/server/invoke.ts:74` grants authority from that label
(`src/bridge/server/capabilities.ts:97-100`).

So a page holding `window:create` obtains a window with whatever authority the config gives the requested
label. No gate compares the requested label with the caller's authority: `src/plugins/window.ts:78` passes
only `args` to `createWindowCommand` (`window-create.ts:22-25`), so no caller identity reaches it. The
duplicate-label gate (`window-create.ts:100`) only blocks labels already open or tracked.

Reachable: `src/bridge/capability-binding.test.ts:20-31` uses `main: ["safe"]` vs `admin: ["secret"]`, and
`src/bridge/window-authority.test.ts:25-31` uses `worker: ["create"]` vs `main: ["echo"]`.

## The invariant the fix must establish and test

**A window created from a page can never hold authority the calling page does not already hold.** A page's
`window:create` may produce a child whose capability set is a subset of the caller's; it must be refused
outright when the requested label is not declared for windows in the config, or when that label's grants
exceed the caller's.

Keep the feature working: an app's own main page must still open its declared secondary windows, and
host-initiated windows (configured ones) must still open at startup.

## Direction, and the trap to avoid

`src/app-windows.ts:42-43` uses the same seed path for configured windows, so narrowing the seed rule in
`handler.ts` alone breaks startup. The narrow fix is at the create site: stop handing a page-initiated
create the process seed, mint a **fresh non-seeding, label-bound** document token for the authorised label
(`document-tokens.ts:38-41` shows the non-seeding shape), pass that in the child URL, and leave the seed
path for host-initiated creates.

Whatever mechanism you choose, it must (a) refuse a label the config does not declare as a window, (b) refuse
a label whose grants are not a subset of the caller's, (c) keep the existing duplicate-label refusal, and
(d) not widen `seeds` in `handler.ts`. If the smallest correct change differs from the above, say so in the
report with the line that forced it — but do not weaken the invariant.

## Tests

Add to `src/bridge/window-authority.test.ts` and/or `src/bridge/capability-binding.test.ts`:

1. A page with a narrow label calls `window.create` naming a privileged label that exists in `grants` but has
   no live window — the create is refused, and no document token for that label is minted.
2. A page creates a label that is declared and whose grants are a subset of its own — the child loads and
   its invoke calls work under that label.
3. The recursion case: a child page attempting the same privileged create is refused too.
4. Configured windows still open (the existing startup test must stay green, not be edited to fit).

Name the test that would have caught the hole if it had existed.

## Gate

Run, in this order, and paste the last line of each into the report:

```
bun check
bun test src/bridge src/plugins/window.test.ts src/plugins/window-create.test.ts
```

If a bridge e2e owns this path, name the script in the report and say it was not run here because a lane
must not launch a GUI. Do not run `bun fmt` without a path list; format only the files you touched.

## Rules

- `rg`/`fd` scoped to a path; no `sed`, no ad-hoc `python3`.
- One writer per file. You own `src/plugins/window-create.ts`, `src/plugins/window.ts`,
  `src/bridge/**` (including `window-identity.ts`, `window-query.ts`, `server/handler.ts`,
  `server/document-tokens.ts`), `src/app-windows.ts`, and the tests named above. Another lane owns
  `src/plugins/shell*`, `src/plugins/sidecar*`, `src/plugins/downloads.ts` — do not touch those.
- No e2e, no GUI launch, no `probe-run`, no process spawns beyond the test runner.
- DO NOT WASTE TURNS: batch every independent call, chain dependent steps, never yield between them. Write
  the report early, then refine it.
- Reply with at most 10 lines: what the invariant is now enforced by, the exact refusal path, the tests
  added, and the two gate results.
