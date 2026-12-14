# Lane B: what actually works on each OS

Read `AGENTS.md` at the repo root. Then run `skill crust` once.

## Job

One question, answered from code and never from a docs page: for a given `namespace.command`, does crust have a real adapter on this platform, a partial one, or only a typed `not-implemented`? A migration report that promises `dialog.savePanel` on Windows is worse than no report.

## You own these files, and only these

- `src/cli/migrate/support.ts`
- `src/cli/migrate/support.test.ts`

Do not touch anything else. Lane A owns `scan.ts` and `project.ts`, a third lane owns the CLI wiring.

## Contract

```ts
export type Support = "real" | "partial" | "none" | "unknown";

export function supports(namespace: string, command: string, platform: NodeJS.Platform): Support;

/** Every namespace crust registers today, so the report can say "no crust equivalent" honestly. */
export function namespaces(): string[];
```

## Where the truth lives

Find the registry by reading, do not assume the paths:

- `src/plugins/**` declares each namespace and its commands.
- `src/runtime-non-darwin.ts` and `src/runtime-plugins-other.ts` are where several namespaces register only to answer `not-implemented`.
- the darwin, windows and linux platform layers decide whether an adapter is mounted.

## The drift trap

A hand-copied table goes stale silently. Prefer deriving the answer from the registry at module load or at test time. If a static map is genuinely simpler, a test must prove that every namespace and command the registry declares is covered by that map, so a new plugin fails the test instead of disappearing from the report. Say in the report which approach you chose and why.

## Rules

- A command that exists but refuses on a platform is `none`, not `partial`. `partial` means some commands of a namespace work there and some do not, and the report must then name which; if the contract cannot express that, widen it rather than lie.
- `unknown` means the registry says nothing, never a guess.

## Proof

- one asserted row per platform class: a darwin-only namespace (`menu`, `shortcut`, `theme`), an all-platform namespace (`tray`, `window`, `fs`), a refusing-on-windows namespace (`power`, `downloads`), and a `partial` namespace (`crash-reporter.configure`)
- the drift test above
- `namespaces()` covers every registered namespace, asserted

Commands: `bun check`, `bun test src/cli/migrate`, `bun run check:lines`. At or under 200 lines per file.

## Rules that bite here

- `rg`, never `grep`. `fd`, never `find`. Explicit paths only.
- Never launch a GUI app, never move the cursor, never `open -a`. This is a pure code question.
- One tree, no worktree.
- Report every factual error you find in this brief.

DO NOT WASTE TURNS: batch every independent call in one turn, chain dependent steps, never yield between them.
