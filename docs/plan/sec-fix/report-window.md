# Report — close the `window.create` capability boundary

## Invariant

A window created from a page can never hold authority the calling page does not already hold.
The invariant is enforced by a bridge-owned policy, not by a gate inside the plugin alone:

- `src/bridge/server/window-create-policy.ts:33` compiles `config.windows` labels, the compiled
  capability table and the document-token ledger into one policy. `grantsWithin` accepts a target
  label only when every action pattern it grants is already allowed to the caller's label.
- `src/bridge/server.ts:61,73` builds that policy and hands it to `createRunner`; `src/runtime.ts:124`
  passes `runConfig.windows` so a real app's declared labels reach the bridge.
- `src/bridge/server/invoke.ts:106-108` attaches a per-call `windowCreate` view **only** to the
  `window.create` handler, bound to `authority` (the label from the bearer token), never to the
  body's `window` hint. No other plugin receives a mint function.
- `src/plugins/window-create.ts:109-121` refuses a label before minting, then appends a fresh
  non-seeding document token bound to the authorised label. The process seed is no longer read here;
  `src/app-windows.ts:43` keeps the seed path for host-initiated configured windows.
- `src/bridge/server/handler.ts:33,63` was not widened: `seeds` still contains only the process token.
  A child token is minted directly by `document-tokens.ts:48`, so a navigation presents a known
  non-seeding credential and is served without a mint redirect.

## Exact refusal path

`handler.ts:167-169` maps the bearer token to `authority` → `invoke.ts:106-108` injects
`windowCreateAuthority(policy, authority)` → `window-create.ts:113-114` calls `authority.refusal(label)`
→ `window-create-policy.ts:62-66` returns `undeclared-window` when the label is absent from
`config.windows`, or `unauthorized-label` when its grants exceed the caller's →
`authorityFailure` returns a typed `WindowFailure` before `authority.mint` runs →
`failure-status.ts:55` answers HTTP 400 with that value. Duplicate labels keep their own refusal at
`window-create.ts:137-138`, after the authority check.

## Tests

Hole-catcher (would have caught the escalation): **"window.create refuses a label whose grants
exceed the caller's"** — a worker page names `admin`, which exists in `grants` with no live window;
the create is refused with `unauthorized-label`, no adapter call happens, and
`documentTokenCount()` is unchanged.

- `src/bridge/window-authority.test.ts`: privileged-label refusal + no mint, undeclared-label
  refusal, allowed `child` whose grants fit inside the caller's (child document served directly with
  no mint redirect, `test:echo` works, `test:secret` is 403), authority-absolute URL refusal,
  protocol-relative redirect refusal.
- `src/bridge/window-create-recursion.test.ts`: a child page's own document token cannot repeat a
  privileged create. Split out of `capability-binding.test.ts` because that file exceeded the
  200-line cap; parsing still runs under `src/bridge`.
- `src/plugins/window-create-token.test.ts`: updated to supply the bridge's per-call authority
  context; the first test sets a process seed of `process-seed` and asserts the URL carries `tok-1`,
  proving the seed is never appended.
- `src/bridge/document-token.test.ts`: updated to assert a recorded process token never rides on a
  page-initiated create.
- `src/app-windows.test.ts`: unchanged and green — configured windows still open at startup.

## Gate

Commands run in the brief's order:

- `bun check` → `Found 45 errors in 1 file, checked 0 files [84.04ms]`. Red on
  `scripts/build-native/plan.ts`, an untracked file owned by another lane (syntax errors at :45).
  Not touched here.
- `bun test src/bridge src/plugins/window.test.ts src/plugins/window-create.test.ts` →
  `Ran 210 tests across 34 files. [1148.00ms]` — `210 pass`, `0 fail`.

Extra verification: scoped `bun check` over every file touched here →
`✓ No type errors in 488 files [98.75ms]`; `bun run check:lines` →
`check:lines  PASS  no file exceeds 200 lines under src, scripts, examples, site, templates`;
`bun fmt --check` on touched files → all formatted.

`bun run e2e:window` (`scripts/e2e-window.ts`) owns `window.create` through real `NSWindow`s. Not run
here: a lane must not launch a GUI. The fixture was updated in this change (section below).

## Fixture for the GUI e2e (added)

- Fixture: `scripts/window/fixture/config.ts` (`CONFIG_SOURCE`), driven by
  `scripts/window/fixture/page.ts`; refusal check in `scripts/window/checks/negatives.ts`.
- The declared set is now `config.windows` labels **plus** `security.grants` keys
  (`src/bridge/server/window-create-policy.ts`). `config.windows` cannot carry a dynamic child: it
  opens at startup, so a create would be `duplicate-label`. A grants entry declares a label without
  opening one.
- Declared in grants: `relative`, `absolute`, `spawn` with `windows` (`window:*`) plus `reporting`
  (`app:*`) — exactly the driver's grants, so each creates and its child page can report.
  `main`/`other` remain the only startup windows and hold the same two capabilities.
- Adversarial `master` is declared with `windows` + `reporting` + `privileged` (`shell:spawn`), one
  action the driver lacks. `page.ts` reports `escalate` and `escalatelist`; `negatives.ts` asserts
  `escalate refused`: a typed `unauthorized-label` and a list still showing only `main`/`other`.
  Both tags and the assertion name are in `scripts/window/expectations.ts`. The stale comment in
  `scripts/window/checks/creates.ts:77-80` now names a non-seeding token.
- Proof without GUI: `scripts/window/fixture/config.test.ts` loads `CONFIG_SOURCE` through crust's
  `loadConfig`, asserts the two startup labels, that `relative`/`absolute`/`spawn`/`master` are
  declared, that the driver references each, and that `master` is not a startup window — pass.
  `src/bridge/window-create-policy.test.ts` drives a real bridge: grants-only `child` opens,
  `master` with an extra grant is refused before any adapter create — pass.
- Re-run after the fixture change: `bun test src/bridge src/plugins/window.test.ts
  src/plugins/window-create.test.ts` → `Ran 211 tests across 35 files` — 211 pass, 0 fail.
  Scoped `bun check` → `✓ No type errors in 502 files`; `check:lines` PASS.

When the coordinator runs `bun run e2e:window`, every assertion must PASS: `create relative`,
`child relative`, `create absolute`, `child absolute`, `create`, `spawn open` (declared subset
labels really open and their own pages report), `recreate`, `duplicate`, `bad size`, `bad fraction`,
`bad url`, `refused nothing`, and the new `escalate refused` with `unauthorized-label` and no added
window. The final line must be `e2e-window: PASS  65/65 assertions  <time>s` with exit 0 (the
assertion count is one above the previously recorded 64). A red `create relative`/`create absolute`/
`create` means the grants-only labels were not declared; a red `escalate refused` means the subset
gate is broken.

## Second pass — the adversarial review

Addressed all three items in `docs/plan/sec-fix/review-window.md`. Nothing under `scripts/window/**`
was touched here; that lane's fixture and its test `a grants-only child opens; a label with an extra
grant is refused` were left exactly as found.

### 1. Token leak through leading whitespace

`src/plugins/window-create.ts` now normalises a page URL before both the scheme/authority check and
`isBridgeOrigin`: TAB/LF/CR are removed anywhere, then leading and trailing whitespace and C0
controls are stripped. A whitespace-only URL answers `invalid-url`. The normalised string is also the
one handed to the adapter, so the checked string and the string the webview resolves agree.
` https://evil.example/x` and ` //evil.example/x` are now foreign by the first byte and pass through
without a token; a bridge-owned URL with leading whitespace still receives its issued token.

`src/plugins/window-create-token.test.ts` adds `leading whitespace cannot carry the token to a
foreign origin` (space and tab for both the scheme and protocol-relative forms, plus NUL and CRLF;
each asserts the exact adapter call with no token) and `leading whitespace on a bridge URL is
normalised before the token is appended`. These are the variants the review measured as leaking
before this change.

### 2. Empty grants — an explicit decision

A declared label with no grants is an **allowed child with no authority**, not a refusal. Config
declared it, so the author intended it to be creatable; its empty action set fits every caller, and
the child token binds to that label, whose `actionsFor` is empty, so it can invoke nothing. Pinned in
the new `src/bridge/window-empty-grants.test.ts` by `a declared label with no grants opens but holds
no authority`: the child opens and its `test:echo` answers 403 while the caller's answers 200. The
fixture lane's grants-only test was not edited and does not conflict with this decision.

### 3. Example and guide regression

`examples/multi-window/crust.config.ts` declares `scout` in `security.grants` with `view` + `ready`
(window reads/resize and `app:ready`), a strict subset of `main`'s `windows` + `reporting`, so the
page's runtime create succeeds without opening the label at startup. `examples/multi-window/README.md`
records why. The new bridge test also drives that shipped config and asserts `window.create` for
`scout` succeeds.

`site/app/docs/guides/window/page.mdx` now declares `second` beside `main` in the config snippet,
explains the `windows`-versus-`grants` declaration rule and the subset refusal, replaces the stale
"seed token" wording with the fresh token minted from caller authority, documents URL normalisation,
and lists `undeclared-window` and `unauthorized-label` among the 400 failures.

### Gate for this pass

- `bun test src/plugins/window-create-token.test.ts src/bridge/window-empty-grants.test.ts
  src/bridge/window-create-policy.test.ts src/plugins/window-args.test.ts` → 14 pass, 0 fail.
- `bun test src/bridge src/plugins/window.test.ts src/plugins/window-create.test.ts
  src/plugins/window-args.test.ts src/plugins/window-create-token.test.ts` → 225 pass, 0 fail.
- Scoped `bun check` on every touched TS file → no type errors (385 files); `bun fmt` and
  `bun fmt --check` on those files → pass; `validateConfig` accepts the edited example config.
- `bun run check:lines` → PASS; `bun run site:build && bun run check:links` → PASS, 65 routes.
- Full `bun run test` → 3280 pass, 3 fail, 1 error. All four are foreign-lane files, untouched here:
  `scripts/build-native/plan.ts:45` fails to parse, so `scripts/harness/focus.test.ts` also fails its
  top-level classification; `src/perf/off.test.ts` cannot import `./window-create-policy.ts` because
  `src/bridge/server/invoke.ts:14` gained that relative import and the baseline rewrite at
  `src/perf/off.test.ts:50-55` has no rule for it. The perf lane owns that file; no edit was made.
- No GUI, e2e, commit or push in this pass. `scripts/window/**` remains owned by the other lane.
