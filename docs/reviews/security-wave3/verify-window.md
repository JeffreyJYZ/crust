# Verify — window.create boundary and child-process env (wave 3 findings 1 and 3)

Read-only verification against the current tree (`main`, HEAD `81068ae`). No source file was changed,
no gate run, no process spawned. Every `file:line` below was read in this turn.

## Verdicts

| Finding | Verdict | One-line reason |
| --- | --- | --- |
| 3 — `window.create` crosses the capability boundary | **confirmed** | In a built app the page-supplied `label` is written to the child URL with the process seed; a top-level navigation mints a document token bound to that label, and invoke reads capability authority from the bound label. No check authorises the caller to create that label. |
| 1 — child processes inherit `CRUST_BRIDGE_TOKEN` | **confirmed but overstated** | The env spreads are real, but the variable is set only under `crust dev`, carries a non-seeding document token already injected into the dev page, and `printenv` is in a test fixture, not the shipped allowlist; no seed token reaches a child. |

## Finding 3 — claim-by-claim

| Claim | Verdict | `file:line` | What the code actually does |
| --- | --- | --- | --- |
| `setBridgeToken` stores the process token where `window-create` can read it | confirmed | `src/bridge/window-identity.ts:53-61`, `src/runtime.ts:154` | Module-level `bridgeToken`/`bridgeOrigin`, writer `setBridgeToken`, reader `currentBridgeToken()`. `runtime.ts:154` records `bridge.token` only when `runConfig.dev?.url` is absent (built app); `undefined` under `crust dev`. |
| `window-create` reads it | confirmed | `src/plugins/window-create.ts:83` | `const token = currentBridgeToken()` — the process seed, not the caller's document token. |
| Child URL carries the label **and** the process token | confirmed | `src/plugins/window-create.ts:90-95`, `src/bridge/window-query.ts:38-43`, `src/bridge/window-identity.ts:149-159` | `withForcedWindowLabel(document, parsed.options.label)` writes the `window.create` `label` argument; `withToken(labelled, token)` appends the seed. `window-args.ts:99-100` shows the label is whatever the page sent. A page-supplied `?window=` in the URL is replaced (`window-query.ts:30-42`) — that closes URL smuggling only. |
| Handler accepts a process token as seed and mints bound to the URL label | confirmed, with a gate | `src/bridge/server/handler.ts:33`, `:49-56`, `:63-64`, `src/bridge/server/document-tokens.ts:43-49` | `seeds` defaults to the process token alone. `serveDocument` reads `label = windowLabelFromSearch(url.search)`, then `if (seeds.has(presented) && origin === null)` mints. Label comes from the URL, not the body. The `origin === null` arm blocks a page `fetch`; a native top-level window navigation carries no Origin, so the child navigation passes. The minted token is explicitly non-seeding (`document-tokens.ts:38-41`). |
| Capability authority is taken from that bound label | confirmed | `src/bridge/server.ts:55-56`, `src/bridge/server/state.ts:21`, `src/bridge/server/handler.ts:168-169`, `src/bridge/server/invoke.ts:74`, `src/bridge/server/capabilities.ts:97-100` | `labels` maps token → label; `authority = state.labels.get(credential)`; `capabilities.allows(authority, candidate)` looks up per-label patterns. The page's body `window` only routes (`invoke.ts:29-32`, `:61-62`). Same string throughout: the `?window=` value written at mint. |
| A gate checks the caller may create *that* label | **none for the label** | `src/plugins/window.ts:78`, `src/plugins/window-create.ts:22-25`, `:100` | `createWindowPlugin`'s `create` passes only `args` — no `PluginContext`, no caller authority — so `createWindowCommand` cannot compare the requested label with the caller's grant. Three other gates exist: duplicate-label (`window-create.ts:100` plus the adapter contract at `window.ts:3`) blocks labels already held or tracked, so an **open** `admin` window cannot be recreated; `seeds` (`handler.ts:33`) excludes document tokens from minting; `origin === null` (`handler.ts:63`) excludes `fetch`. No label allowlist, no same-label restriction, no per-window capability narrowing. |
| Recursion from a child page | confirmed | `src/bridge/window-identity.ts:49-55`, `src/runtime.ts:154`, `src/bridge/server/handler.ts:33`, `src/bridge/capability-binding.test.ts:119-134` | `setBridgeToken` runs once in the host process; child windows are webviews in that same process, so a child's `window.create` reads the same process seed and can repeat the trick. A child's own document token is not a seed, so rebinding by `fetch` fails (the test at `:119-134` proves that); `window.create` is the route that bypasses it. |

**Decisive qualification.** The review's five steps are accurate. What earlier fixes closed was the
*URL* vector (`withForcedWindowLabel`) and the protocol-relative `Location` leak
(`src/bridge/window-authority.test.ts:110-116`); the regression test at
`src/bridge/window-authority.test.ts:74-108` has a `worker` create a child labelled `child`, which has
no grants, so it does not test the stronger label. The phrase "request a window labelled admin" only
fails when `admin` is already open or tracked; a privileged label that exists in `grants` but has no
live window is creatable.

**Reachable config with differing capability: yes.** `site/public/SKILL.md:95-98` documents
`grants: { main: ["app", "fs"], admin: ["app"] }`. `src/bridge/capability-binding.test.ts:20-31`
uses `main: ["safe"]` vs `admin: ["secret"]`. `src/bridge/window-authority.test.ts:25-31` uses
`worker: ["create"]` vs `main: ["echo"]` — exactly the precondition. Plugins are process-wide
(`src/runtime-plugins.ts:60-67`, `:83-89`), so every window mounts the same plugin registry; the
*authority* differs because `compileCapabilities` builds one pattern list per label
(`src/bridge/server/capabilities.ts:77-100`). Thus "same plugin set" is true only at registration,
not at the gate. Stock templates ship a single `main` label (`templates/*/crust.config.ts`), so a
default app has no second label to escalate to.

**Severity: high.** Full capability-boundary bypass in a built app once a page holds `window:create`
and a privileged label is untracked. Not critical only because it needs that grant and the stock
scaffolds have one label.

**Smallest correct fix.** Change `createWindowCommand` (`src/plugins/window-create.ts:22-25`, `:83-95`)
and its caller `createWindowPlugin` (`src/plugins/window.ts:78`) to pass the request context: stop
appending the process seed for a page-initiated create; let the host mint a non-seeding document token
for a label validated against an allowlist derived from the caller's authority or the configured
windows. Narrowing `handler.ts:63` alone is insufficient — configured windows use the same seed path
(`src/app-windows.ts:42-43`) and would break.

## Finding 1 — claim-by-claim

| Claim | Verdict | `file:line` | What the code actually does |
| --- | --- | --- | --- |
| `runtime-host.ts` puts `CRUST_BRIDGE_TOKEN` in the runtime env | confirmed but dev-only | `src/runtime-host.ts:100-102`, `src/vite.ts:16-17`, `src/runtime.ts:139-145` | `process.env[BRIDGE_TOKEN_VAR] = pageToken`. `BRIDGE_TOKEN_VAR` is `"CRUST_BRIDGE_TOKEN"`. `publishDevHandshake` is called only when `runConfig.dev?.url` is set, so a built app never sets the variable. `pageToken` is `tokens[main]` (`:91`), a non-seeding document token (`src/vite.ts:38-39`), **not** the process seed. |
| `shell.ts` spawns with `{...process.env, ...plan.env}` | confirmed | `src/plugins/shell.ts:97` | Exact shape; `plan.env` is page-supplied and refused unless the host opts in (`src/plugins/shell-env.ts:54-60`). |
| `sidecar-control.ts` spawns sidecars with `process.env` | confirmed | `src/plugins/sidecar-control.ts:70`, `src/plugins/sidecar-process.ts:14-16` | `spawnChild([target, ...argv], { env: process.env as Record<string,string> })`, forwarded to `Bun.spawn`. Difference from shell: no `plan.env` overlay; sidecar names are host-declared (`sidecar-control.ts:38-43`), args are page-supplied. |
| Both return child output to the page | confirmed | `src/plugins/shell.ts:121-135`, `src/plugins/sidecar-control.ts:84-87` | `shell.output` returns captured stdout/stderr; sidecar emits stdout and stderr as `sidecar-stdout` bridge events. |
| `printenv` is in the shell fixture allowlist | confirmed, test-only | `src/plugins/shell-fixture.ts:21` | `ALLOW = ["cat","echo","printenv",…]` belongs to `shellHarness`. The shipped default is deny-by-default: `shellRules` reads `options.allow ?? []` (`src/plugins/shell-resolve.ts:66-76`, `:26-27`), and the runtime passes `shell?.allow` (`src/runtime-plugins.ts:60-63`). No template config declares `shell.allow`. |
| A page can read the variable back | conditional, not a built-app default | `src/vite.ts:41-43`, `:49-70`, `src/runtime-host.ts:91` | Requires `crust dev` **and** a host that explicitly allowlists an env-printing program **and** a `shell:spawn`/`sidecar:spawn` grant. In dev the page already receives its label-bound token injected by Vite; the env carries `main`'s token, so the escalation is a lower-label dev page gaining `main`'s document token, not a seed. `docs/reviews/next-wave/defects.md:160-162` already declined to count generic env inheritance because the host chooses the allowlist. |
| Scrub step exists | absent | `src/plugins/shell.ts:94-101`, `src/plugins/sidecar-control.ts:68-77` | No `delete env.CRUST_BRIDGE_TOKEN` or equivalent in production code; the only `delete process.env[…BRIDGE_TOKEN…]` hits are test teardown. |
| Token value is process token or narrower | narrower | `src/runtime-host.ts:91`, `src/vite.ts:16`, `src/bridge/server/handler.ts:33` | Non-seeding dev document token; a child cannot use it to mint another label. |

**Severity: low–medium.** Real env inheritance and output return, but dev-only, host-opt-in, and a
token the main dev page already holds. No built-app seed leak, no new authority for a `main` page.
Worth a defence-in-depth scrub, not a capability-boundary failure.

**Smallest correct fix.** Scrub the variable from both child environments — a shared `childEnv()`
helper used at the `Bun.spawn` calls in `createShellPlugin`'s `spawn`
(`src/plugins/shell.ts:89-101`) and `makeSidecarCommands`' `spawn`
(`src/plugins/sidecar-control.ts:68-77`). Removing the write at `src/runtime-host.ts:102` alone would
also break the dev-server token hand-off at `src/cli/dev/frontend.ts:21`.
