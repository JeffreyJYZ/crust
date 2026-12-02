# Report — data lane (findings 9, 10, 17, 21, 25)

Tree `main` at `eef278f`. One tree, no worktree, no commit, no GUI, no e2e. Files owned: `src/bridge/client/**`, `src/bridge/server/assets.ts`, `src/bridge/server/bytes.ts`, `src/plugins/stronghold*`, `src/plugins/database*` (read only — another lane's current changes left untouched), and the runtime scope construction. `src/runtime-plugins.ts` had unrelated in-flight edits from another lane; only the `scopedPlugins(fs, …)` call was changed.

## 9 — ordinary invoke selects the binary route

**Changed:** `src/bridge/client/invoke.ts`. When the `args` argument is a `Uint8Array`, the POST goes to `/_crust/invoke?plugin=…&command=…&window=…` with `content-type: application/octet-stream` and the bytes as the body. Every other argument keeps the existing JSON body. On the content-world path the same argument is forwarded to `crustInvoke` as `{ __crustInvokeBinary: <base64> }`, because that relay only crosses worlds as JSON strings.

**Test:** `src/bridge/client/invoke-binary.test.ts` — `a Uint8Array argument reaches the handler as bytes, not numeric keys` asserts `args instanceof Uint8Array`, byte length and PNG magic at the handler; it fails on the old JSON client. `every non-binary argument still goes through the JSON body` pins the unchanged path. `the content-world relay receives a tagged binary envelope` asserts the page-side forwarding shape.

**Deliberately not changed:** the server binary route in `src/bridge/server/invoke-request.ts` already decodes this body; no handler needed a new argument form.

## 25 — recursive encoder and reviver with explicit limits

**Changed:** `src/bridge/server/bytes.ts` and `src/bridge/client/reviver.ts`. Both walks are recursive with `MAX_DEPTH = 32`, `MAX_NODES = 20_000` (primitives included), and an ancestor cycle set. A repeated ancestor becomes `null`; a value beyond a limit is left as it was. Depth-1 cases (`bytes` as the whole result and as one property) keep the same tagged shape and byte-identical JSON for non-binary results. `escapeLiteral` now walks its payload recursively instead of resetting the budget.

**Tests:** `src/bridge/server/bytes.test.ts` — `a BLOB two levels down is tagged, and a plain result is left byte-identical` (fails on the old depth-1 encoder), `a tagged key that is real data stays data at every depth`, `a cycle is broken instead of recursing forever`, `depth and node bounds stop the walk at explicit limits`. `src/bridge/client/reviver.test.ts` asserts revival inside `rows[0]` and `row`, the literal escape, and the same three limits. `src/bridge/client/invoke-binary.test.ts` — `a BLOB nested in rows and in one row survives the round trip` proves the full page-to-handler-to-page path.

## 10 — per-app filesystem scope store

**Changed:** `src/runtime-i18n-scope.ts` accepts a `ScopeIdentity { root, app }` and passes it to both `createFsScope` and `createFsPlugin`; `src/runtime-plugins.ts` supplies the same `appRoot` already used for `store`, `database` and `stronghold`. The `i18n`/`preview` inherited scope uses that same instance, so all three now read the app's own `scope.json` rather than the bare `crust/` one.

**Test:** `src/runtime-plugins-fs-scope-per-app.test.ts` — `two app ids read different scope.json files, and one revoke leaves the other intact` seeds two different persisted grants, asserts each app sees only its own, revokes in app A and reads app B's file unchanged. It fails on the old rootless `scopedPlugins(fs)`.

**Deliberately not changed:** `src/plugins/fs-scope.ts`, `src/plugins/fs-scope-path.ts` and `src/plugins/fs.ts` (other lanes were editing them). No new config key was needed: the existing `root`/`app` options were already there and unused by the runtime.

## 17 — asset path canonicalisation

**Changed:** `src/bridge/server/assets.ts` canonicalises both the configured root and the requested file with `canonical` from `src/plugins/fs-scope-path.ts`, then checks `contains(root, file)` before opening the canonical path. A symlinked leaf or symlinked ancestor resolving outside the root answers `bad-request` (400); dangling links resolve through their target as the fs scope already does.

**Tests:** `src/bridge/server/assets-symlink.test.ts` — `a symlinked leaf whose real path leaves the root is refused` and `a symlinked ancestor directory cannot smuggle a file past the root`. Both return the outside file on the old lexical check. Existing encoding/reload tests still pass.

## 21 — Stronghold entry binding

**Changed:** `src/plugins/stronghold-crypto.ts` adds `entryAad(id, field)` and optional AAD on `seal`/`unseal`; `src/plugins/stronghold-binding.ts` (new) owns `sealEntry`, `readEntry`, `readName`, `openEntry`, `namesOf` and `bindStore`; `src/plugins/stronghold.ts` uses them so `get` verifies the decrypted name against the requested key and `keys` verifies each name against its HMAC id. `src/plugins/stronghold-file.ts` was split at the cap: constants, validator and KDF bounds moved to `src/plugins/stronghold-file-format.ts` and are re-exported from the old path, so every existing import still resolves. New vaults carry `binding: "entry-aad-v1"` from creation.

**Migration/detection:** absence of the `binding` field identifies an old vault. `open` re-seals every entry under its id's AAD and atomically rewrites the file under the file lock already held there, then uses the upgraded snapshot. The file version stays 1, so older crust builds can still open the migrated file. A legacy entry whose stored name does not HMAC to its id is refused as `corrupt` rather than migrated. Historical tampering in a pre-binding vault cannot be retroactively detected — after migration, later swaps are refused.

**Tests:** `src/plugins/stronghold-binding.test.ts` — `an old vault still opens, keeps its secrets and is migrated on disk` (the old code had no migration), `swapping two values between entries answers corrupt` (old `get` returned the other secret), `a name that decrypts but belongs to another id is refused`. Existing stronghold, KDF, concurrency and legacy tests all pass.

## Behaviour changes (for the changelog)

- `invoke(plugin, command, new Uint8Array(bytes))` now sends the bridge's binary route; before it serialised the array to numeric keys and a handler such as `clipboard.writeImage` answered `bad-request`. All other arguments are unchanged.
- On a content-world page, binary arguments are forwarded as `{ __crustInvokeBinary: base64 }`. The relay must learn that tag before the darwin built-app path works (see below).
- Nested `Uint8Array` results, including SQLite BLOBs in `rows[n][column]` and `row[column]`, now arrive as `Uint8Array` instead of numeric-key objects.
- Cyclic result values are replaced with `null`; walks stop at depth 32 or 20,000 visited values. Neither shape could previously cross JSON intact.
- Persisted `fs.scopeAllow` grants are now read from and written to each app's own state root. An existing bare `crust/scope.json` is not migrated or read; re-grant paths through the host's `fs.scope` config if an app relied on it.
- Dev asset requests through a symlink that leaves the asset root now answer 400 instead of serving the outside file.
- Stronghold vaults gain a `binding` field and entries are AAD-bound; an old vault is upgraded on first `open`, and a copied/swapped ciphertext now answers `corrupt` instead of the wrong secret.

## Not fixed, needs a decision

- **Finding 9, darwin relay:** `src/platform/darwin/content-world-source.ts` (`CONTENT_WORLD_SOURCE`) still JSON-stringifies every `crust:req` and POSTs `application/json`. It must detect `__crustInvokeBinary`, base64-decode it, and POST the bytes to `/_crust/invoke?plugin=…&command=…&window=…` with a non-JSON content type. That file is outside my ownership, so I did not edit it; the browser fetch path and the page-client forwarding shape are done and tested. The server binary route needs no change.
- No other finding is blocked.

## Gate lines

```
✓ No type errors in 517 files [89.60ms]
 76 pass
 0 fail
Ran 76 tests across 16 files. [3.69s]
check:lines  PASS  no file exceeds 200 lines under src, scripts, examples, site, templates
```
