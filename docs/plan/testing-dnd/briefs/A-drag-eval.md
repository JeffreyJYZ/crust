# Lane: drag and drop plus eval on the testing surface

This is a crust framework change, not the app. Read `AGENTS.md` at the repo root, then run `skill crust`.

## Why

A drop-target UI cannot be driven by `crust test` today. `drive` has pointer and mouse verbs only: there is no `DragEvent`, no `DataTransfer`, no `dragenter`, `dragover`, `dragleave` or `drop` anywhere in the shipped testing surface, proven by a pointer drag across a drop zone leaving it inert. There is also no eval verb, so a test cannot call an internal seam in the page and apps ship dev-only test controls instead.

## What to add

Commands in the `testing` namespace, which is registered only under a test run:

- `testing.dragEnter`, `testing.dragOver`, `testing.dragLeave`, `testing.drop`, each taking `{ x, y, files?: { name, type?, base64? }[] }`
- `testing.eval` taking `{ expression, awaitPromise? }`, returning `{ ok, value, error? }`

Behaviour that matters:

- The drag verbs construct a real `DataTransfer`, add one `File` per entry (`items.add(new File([bytes], name, { type }))`), and dispatch the matching `DragEvent` at the point, `bubbles: true, cancelable: true`, with `clientX`/`clientY` set. A drop answers what the page decided: `defaultPrevented`, the element under the point (tag, id, class), and its `data-*` attributes, so a test can assert a visual state without a screenshot.
- A directory cannot be synthesised, because no browser API builds a `FileSystemDirectoryEntry`. Say so in the docs rather than leaving a reader to discover it.
- `eval` runs one expression in the page and returns a JSON-serialisable value. It must use the existing eval deadline machinery in `src/plugins/testing-darwin.ts` and `testing-eval-queue.ts`, never block the run loop, cap the serialised answer (say 64 KiB) and refuse a promise when `awaitPromise` is false. It exists only inside a test run; the namespace already guarantees that, so do not add a second switch.
- On Windows and Linux the `testing` namespace answers `not-implemented`, as it does today. Do not change that.

## Client and docs

- `src/test/page.ts`: add `drive.drop`, `dragEnter`, `dragOver`, `dragLeave` and `eval` with typed results, matching the existing style.
- `site/app/docs/reference/api-testing/page.mdx`: document all five with a drop-zone example, and state the directory limit plainly.
- `site/public/SKILL.md`: update the command table if `bun run skill:check` requires it.

## Proof

- a unit test with the fake page platform asserting each verb's payload and the answer shape, including a drop whose handler calls `preventDefault`
- an e2e in `scripts/e2e-test-command.ts` or its own script: a scratch page with a drop zone that counts a drop of two files, driven by `drive.drop`, plus `drive.eval` returning a value and a refusal when the expression throws
- `bun check`, `bun run test`, `bun run check:lines`, `bun run skill:check`, `bun run e2e:test`

## Rules

- `rg`, never `grep`. `fd`, never `find`. Explicit paths.
- Never launch a GUI app by hand; `crust test` with activation never is the only way to run one, and it is allowed.
- One tree, no worktree. Every file at or under 200 lines.
- Report every factual error you find in this brief.

DO NOT WASTE TURNS: batch every independent call in one turn, chain dependent steps, never yield between them.
