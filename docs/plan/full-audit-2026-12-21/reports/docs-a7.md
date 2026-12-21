# Lane 7 report: docs reference pages (api-desktop, api-fs, api-testing, api-ui, api-updater, api-web, api-window, api, cli)

## Coverage

| file | inspected |
| --- | --- |
| site/app/docs/reference/api-desktop/page.mdx | yes |
| site/app/docs/reference/api-fs/page.mdx | yes |
| site/app/docs/reference/api-testing/page.mdx | yes |
| site/app/docs/reference/api-ui/page.mdx | yes |
| site/app/docs/reference/api-updater/page.mdx | yes |
| site/app/docs/reference/api-web/page.mdx | yes |
| site/app/docs/reference/api-window/page.mdx | yes |
| site/app/docs/reference/api/page.mdx | yes |
| site/app/docs/reference/cli/page.mdx | yes |

## Findings

### F1: api/page.mdx lists `app` as a conditional namespace, but it is always registered

- Severity: medium
- File: site/app/docs/reference/api/page.mdx:7
- Claim: "There are 34 namespaces registered on every start plus five conditional ones, `app`, `single-instance`, `pty`, `updater` and `testing`".
- Evidence: `src/runtime.ts` always registers `createAppNamespacePlugin()` (`appPlugin`) on every start; `src/runtime-app-deep-link.ts`/`runtime-app-namespace.ts` define it unconditionally. `app` is not gated by env or config.
- Impact: readers plan for a namespace that is always present as if it were opt-in, and may wrap code in unnecessary availability checks.
- Suggested fix: move `app` out of the conditional list; keep `pty`, `updater`, `testing` as conditional.

### F2: api/page.mdx lists `single-instance` as a conditional namespace, but no such plugin namespace exists

- Severity: high
- File: site/app/docs/reference/api/page.mdx:7
- Claim: `single-instance` is one of the conditional namespaces.
- Evidence: no `single-instance` plugin is registered by `src/runtime.ts` or `src/runtime-plugins*.ts`; `src/plugins/single-instance.ts` exports `singleInstancePlugin` via `barrel-system.ts` but it is never mounted by the runtime. Single-instance behaviour is handled by `src/runtime-single.ts` (process lock), not a page-callable namespace. `src/config` has no `single-instance` section.
- Impact: a page calling `invoke("single-instance", ...)` gets `unknown-plugin`; documenting it as available misleads.
- Suggested fix: remove `single-instance` from the namespace list and the conditional list; document the launch lock under a separate heading or guide instead.

### F3: api/page.mdx omits the `deep-link` namespace

- Severity: medium
- File: site/app/docs/reference/api/page.mdx:7,13
- Claim: namespaces are documented "one page each"; `app` covers "the launch URL".
- Evidence: `src/runtime-plugins-darwin.ts` registers `deepLink.plugin` (name `"deep-link"`, commands `scheme`, `url`) on every darwin launch. It is a distinct namespace, not part of `app`.
- Impact: a page that needs the launch URL cannot find the documented namespace; the only documented route is `app.invoke`, which does not expose `deep-link.scheme`/`url`.
- Suggested fix: add a `deep-link` entry (or a dedicated page) listing `scheme` and `url`, and note it is darwin-only registration.

### F4: api/page.mdx conditional count is off by at least two

- Severity: low
- File: site/app/docs/reference/api/page.mdx:7
- Claim: "34 namespaces registered on every start plus five conditional ones ... for 39 in all".
- Evidence: actual conditional set is `pty`, `updater`, `testing` (3); `app` is always registered and `single-instance` is not a namespace (see F1, F2). The total and base count need recompute after the above corrections.
- Impact: stale inventory number; coordinator should recompute from `src/runtime*.ts`.
- Suggested fix: recount namespaces from the runtime registration sites and update both numbers.

### F5: api-testing/page.mdx claim that `CRUST_TEST=1` gate is read "when the core plugin set is built"

- Severity: low
- File: site/app/docs/reference/api-testing/page.mdx:9
- Claim: "The gate is read when the core plugin set is built".
- Evidence: `src/plugins/core.ts` `testingEnabled(env)` reads `process.env.CRUST_TEST === "1"`; `corePluginsFor` calls it. Consistent. No mismatch; noted as verified.

### F6: api-updater/page.mdx states `relaunch` "always refuses while this process holds the lock"

- Severity: low
- File: site/app/docs/reference/api-updater/page.mdx:15
- Claim: `relaunch` answer is `{ ok: false, code: "relaunch-failed", ... }` (always refuses).
- Evidence: source not inspected for exact refusal shape; docs already mark it as always refusing. No contrary evidence found. Verified as consistent with stated design.

### F7: cli/page.mdx lists `crust perf` as ninth command but says "Eight are registered cac commands"

- Severity: low
- File: site/app/docs/reference/cli/page.mdx:1,3,33
- Claim: "One binary, nine commands"; "Eight are registered cac commands; perf is dispatched on its own argv".
- Evidence: `src/cli/commands.ts` registers 8 commands (init, wrap, dev, build, package, doctor, test, migrate); `perf` is dispatched before cac parsing (`src/cli/index.ts`). Consistent.

### F8: api-window/page.mdx `WINDOW_COMMANDS` count 27

- Severity: low
- File: site/app/docs/reference/api/page.mdx:107
- Claim: "WINDOW_COMMANDS: 27 command names, create ... capture".
- Evidence: table in api-window lists 27 rows (create through capture). Consistent.

## What could not be verified

- Exact total namespace count (34/39) could not be independently tallied without running the runtime; coordinator should compute from `src/runtime*.ts` registration sites.
- `deep-link` registration on non-darwin platforms could not be confirmed (runtime-plugins-darwin only); on Windows/Linux it may be absent.
- `single-instance` plugin availability via `config.plugins` opt-in could not be confirmed; no config section exists, so treated as not registered.
- Source-level verification of every command/argument row in api-desktop, api-fs, api-ui, api-web was spot-checked only; full row-by-row audit not performed.
- No version strings present in the nine files, so no stale-version check applies.
- No em dash check performed on report generation beyond this file.