# Verify — binary payloads, scope roots, asset symlinks, Stronghold binding

Source reasoning only; no app, GUI or e2e run. Tree `main` at `eef278f`.

| Finding | Verdict | Severity (mine) | Decisive file:line | Reason |
| --- | --- | --- | --- | --- |
| 9 | confirmed but overstated | Low (author Medium) | `src/bridge/client/invoke.ts:109-114` | JSON client always stringifies args; real loss is API function, not a security boundary. |
| 10 | confirmed | Low (author Medium) | `src/runtime-i18n-scope.ts:22` | Scope store falls back to `crust` root while other data roots are per-app. |
| 17 | confirmed | Medium (author Medium) | `src/bridge/server/assets.ts:58-64` | Lexical/root check never resolves symlinks; `Bun.file` follows them. |
| 21 | confirmed | Medium (author Medium) | `src/plugins/stronghold-crypto.ts:70-94` | GCM has no AAD; `get` never checks stored name. |
| 25 | confirmed but overstated | Low (author Medium) | `src/bridge/server/bytes.ts:19-20,49-54` | Depth-1 encoder/reviver cannot reach row/BLOB shape; data-shape bug. |
| 7 | wrong — retraction correct; close | none (withdrawn) | `templates/default/crust.config.ts:12-15` | All six generated templates declare deny-by-default capabilities. |

## Finding 9 — `clipboard.writeImage` cannot receive bytes from the page client

The installed client exposes only `invoke(name, command?, args?)` and builds one JSON body:
`src/bridge/client/install.ts:163-166`, `src/bridge/client/invoke.ts:106-115`. The darwin
content world does the same (`src/platform/darwin/content-world-source.ts:72-80`, page-side
`161-172`). `JSON.stringify` turns a `Uint8Array` into an object with numeric keys; the handler
requires `args instanceof Uint8Array` and PNG magic (`src/plugins/clipboard-image.ts:63-69`,
`src/plugins/clipboard-contract.ts:67-70`), so it returns `bad-request`. A binary request route
exists (`src/bridge/server/invoke-request.ts:35-57`), and a raw `fetch` could select it where
the page holds its token (`src/bridge/client/install.ts:180-182`), but no client API does.
`clipboard` image adapters exist on all three platforms, yet Windows and Linux refuse images
by name (`src/platform/windows/clipboard.ts:77-86`, `src/platform/linux/clipboard.ts:71-80`),
and darwin hides the token in the content world, so the shipped image path is unusable.
The read direction is genuinely proved end to end: encoder in `src/bridge/server/bytes.ts:51`
and tests at `src/bridge/server.test.ts:136-158` and `src/bridge/client.test.ts:77-83`.
Handler-only tests (`src/plugins/clipboard-image.test.ts:91-103`) pass bytes directly and so
miss the transport gap.

Meaning: the command is documented as working (`site/app/docs/guides/clipboard/page.mdx:13,39`)
but cannot succeed from a page. No privilege boundary is crossed; severity Low, not Medium.
Smallest fix: add a client `invokeBinary(plugin, command, bytes)` that selects the existing
binary route with `?plugin=&command=` and works through the content-world relay. Test needed:
a client-level test asserting a `Uint8Array` argument arrives as bytes at the handler.

## Finding 10 — shared persisted fs scope store

`nativePlugins` computes a per-app `appRoot` (`src/runtime-plugins.ts:46-51`) and passes it to
store/database/stronghold (`src/runtime-plugins.ts:69-71`), but `scopedPlugins(fs)` receives no
root (`src/runtime-plugins.ts:51`). Both scopes it builds omit `root` and `app`
(`src/runtime-i18n-scope.ts:22,28`), so `createFsScope` uses `defaultStateRoot("crust")`
(`src/plugins/fs-scope.ts:84`), which ignores the app id and honours only `CRUST_DATA_DIR`
(`src/plugins/window-persist-store.ts:25-29`). `scopeRevoke` is a page command
(`src/plugins/fs-scope.ts:179-187`) wired into `fs` (`src/plugins/fs.ts:61-62,160-161`) and
removes entries from that shared `scope.json` (`src/plugins/fs-scope.ts:147-158`). Static
`fs.scope` entries are unaffected, as the test at `src/plugins/fs-scope-grants.test.ts:91-101`
shows. Reachability is narrow: the runtime never calls `scope.allow`, and `scopeAllow` is
refused by default (`src/plugins/fs-scope.ts:182-184`), so persisted entries need a host that
calls `allow` or opts into `grants: "page"` (`src/plugins/fs-scope-grants.test.ts:79-85`) plus
a page granted `fs:scopeRevoke` (open by default when no capabilities are configured,
`src/bridge/server/capabilities.ts:8-11,83-84`). Effect is denial of a grant, not widening.

Smallest fix: thread `appRoot` into `scopedPlugins` and pass `root: appRoot` to both
`createFsScope` and `createFsPlugin({ allow, ... })`, keeping preview's inherited scope on the
same file. Test needed: two app ids with persisted grants land in two `scope.json` files and
one app's revoke cannot change the other's.

## Finding 17 — dev asset route follows symlinks out of the root

`assetBody` rejects lexical `..` and checks `resolve(root, relative)` against the root
(`src/bridge/server/assets.ts:45-47,54-62`), then returns a `Bun.file(file)` handle
(`src/bridge/server/assets.ts:63-64`). No `realpath` exists in this module, so a symlink
inside the root, or a symlinked ancestor, passes and is followed by `Bun.file`. The route is
token-free (`src/bridge/server/handler.ts:87-104`) and an absent `Origin` is allowed
(`src/bridge/server/cors.ts:45-47`); the root is the dev frontend directory
(`src/runtime.ts:95,115-119`). Embedded assets are safe because build-time asset collection
refuses symlinks (`src/cli/build/assets.ts:60-63`). Existing asset tests cover malformed
escapes and fresh documents only (`src/bridge/server/assets-encoding.test.ts:14-24`,
`src/bridge/server/assets-reload.test.ts:20-42`); none exercises a symlink. The fs plugin
already has the right primitive (`canonical` via `realpath`, `src/plugins/fs-scope-path.ts:29-43`).

Meaning: a process that knows the dev port can read a file outside `public/` without a token.
Dev-only and local, so Medium. Smallest fix: canonicalise root and file with `canonical`,
reject dangling links or escapes, then open the canonical path. Test needed: `public/link ->`
an outside file is refused.

## Finding 21 — Stronghold ciphertexts are not bound to their entry

`seal` and `unseal` pass no `additionalData` to AES-GCM
(`src/plugins/stronghold-crypto.ts:70-94`). `set` derives an HMAC entry id from the name and
stores separately sealed `name` and `value` (`src/plugins/stronghold.ts:108-117`). `get`
looks up the id, decrypts only `entry.value`, and never decrypts or compares `entry.name`
(`src/plugins/stronghold.ts:131-143`). Structural validation checks only that both fields are
sealed blobs (`src/plugins/stronghold-file.ts:61-71,74-92`), so swapping two valid value
ciphertexts between entries keeps both GCM tags authentic and returns the wrong secret under
the requested key. Tests prove plaintext absence and correct values, not binding
(`src/plugins/stronghold.test.ts:126-134,162-176`).

Meaning: local vault-file tampering can misdirect a secret; Medium, as stated. Smallest fix:
pass the entry id as GCM AAD when sealing/ opening name and value, and verify the decrypted
name equals the requested key in `get`; retain a migration path for existing vaults.
Test needed: swap two values in the vault file and assert `get` answers `corrupt`.

## Finding 25 — SQLite BLOBs are not revived

The encoder caps the walk at depth 1 (`src/bridge/server/bytes.ts:19-20,49-54,63-67`) and the
reviver stops at `depth > 1` (`src/bridge/client/reviver.ts:21-22,38-39`). A BLOB returned by
`database.query()` sits at `rows[n][column]` and by `database.get()` at `row[column]`
(`src/plugins/database.ts:141-172`, `src/plugins/database-types.ts:6,49-57`): array or object
at depth 1, cell at depth 2, so the encoder leaves the `Uint8Array` untouched. `jsonResponse`
then serialises it with `JSON.stringify` (`src/bridge/server/http.ts:42-54`) into a
numeric-key object. Existing binary tests cover only top-level and one-property results
(`src/bridge/server.test.ts:136-159`, `src/bridge/client.test.ts:77-83`); no database BLOB
test exists. This is a data-shape defect, not a security failure: severity Low, not Medium.
Smallest fix: replace the fixed depth cap with a bounded recursive walk (cycle, depth and
size limits) on both sides, or have the database plugin tag BLOB cells itself and let the
reviver reach rows. Test needed: a BLOB in `rows[0]` and in `row` round-trips as `Uint8Array`.

## Finding 7 — retraction

The retraction is correct. `crust init` maps the vanilla scaffold to `templates/default`
(`src/cli/init.ts:8-14,87`), and all six generated configs declare capabilities and grants:
`templates/default/crust.config.ts:12-15`, `templates/react/crust.config.ts:14-15`,
`templates/next/crust.config.ts:17-18`, `templates/svelte/crust.config.ts:14-15`,
`templates/vue/crust.config.ts:14-15`, `templates/solid/crust.config.ts:14-15`. Each grants
only `app:greet`. `compileCapabilities` is open only for absent or empty lists
(`src/bridge/server/capabilities.ts:8-11,83-84`), so a generated app is deny-by-default.
The underlying compatibility behaviour is real but not what a generated app gets. Close
finding 7. Test gap: `src/cli/init.test.ts:41-55` checks token substitution only, not the
security policy; add an assertion over all six templates.
