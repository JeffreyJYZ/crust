# Report — updater cluster (findings 8, 18, 19, 20, 23)

Tree: `main` at `eef278f`. No commit, push, tag, PR, GUI or e2e run. One tree, no extra worktree.

## Finding → change → proof

### 8 — digest-only updates need a named opt-in

- **Changed:** `UpdaterOptions.allowUnsigned` added. `requiresPublisherKey` in `updater-signature.ts`
  refuses `check` and `download` when there is no pinned `pubkey` and no `allowUnsigned: true`.
  The refusal is `invalid-arguments` with `requires: "updater.pubkey"` and a message naming both
  `updater.pubkey` and `updater.allowUnsigned: true`. `check` moved to `updater-check.ts` so the
  plugin stays under the line cap; its semantics are otherwise unchanged. The gate runs before
  `fetchJson`, `makeTempDir` and `download`.
- **Test:** `src/plugins/updater-wave4-integrity.test.ts`, "with no pin and no opt-in, download and
  check refuse by name before the adapter runs" — asserts both commands refuse, that the adapter
  throws if reached, and that the message names both config keys. A second test asserts an explicit
  `allowUnsigned: true` still permits a digest-only download; a third validates a `crust.config.ts`
  updater section and drives both arms through `createUpdaterPlugin`. `validate-updater.test.ts`
  adds boolean acceptance/refusal for `updater.allowUnsigned`.
- **Old test updated:** `updater-hunt21-integrity.test.ts:56` encoded "an app with no pinned key may
  still download with a digest alone". It now passes `allowUnsigned: true` and says so; the new
  default-refusal test above carries the behaviour change. It was not weakened — the exact same
  success assertion remains, under the explicit opt-in.
- **Deliberately not changed:** page-supplied `signature`/`pubkey` handling, `config` command output
  (no new echoed field), and the pinned-key rule: a pinned app still requires a signature.

### 18 — bound inflation while it happens

- **Changed:** `readEntryData` in the new `updater-inflate.ts` uses
  `node:zlib.inflateRawSync(raw, { maxOutputLength: cap - budget.used })`. Bun's `Bun.inflateSync`
  ignores output limits and its `node:zlib` rejects negative `windowBits`, so raw inflate via
  `inflateRawSync` is the only bounded path that works here. `ERR_BUFFER_TOO_LARGE` becomes an
  `ArchiveError` naming the output limit. Stored entries are capped by the same budget. The
  declared-size check stays only as an early refusal. `readArchive(bytes, cap?)` takes an optional
  cap for tests; production uses `MAX_INFLATED_BYTES` unchanged.
- **Test:** `updater-wave4-integrity.test.ts`, "a small declared size cannot let a large deflate
  stream allocate past the cap" — a 1 MB expansion declares 10 bytes; with a 64 KiB cap the reader
  refuses with `/output limit/` and **not** with `/directory declares/`, proving the decoder stopped
  the allocation rather than the post-hoc metadata comparison. An honest archive under a larger cap
  still reads.
- **Deliberately not changed:** wire-size cap (`MAX_DOWNLOAD_BYTES`), zip64 refusal, CRC handling.

### 19 — symlink cycles as a graph

- **Changed:** `assertNoLinkCycles` in `updater-slip.ts` resolves every link target inside the root,
  indexes each link under all of its path prefixes, and walks the resulting graph with an explicit
  stack and per-node `visiting`/`done` state. A cycle anywhere in the graph throws an `ArchiveError`
  before extraction and before the tree digest. This catches mutual and branched cycles that the
  one-link ancestor check missed. `updater-digest.ts` adds node-count and depth backstops as a
  second line of defence.
- **Tests:** `updater-wave4-integrity.test.ts` covers a two-link loop and a branched four-link loop,
  both asserting `/symlink cycle/`. `updater-wave4-lifecycle.test.ts` drives the mutual loop through
  `download`, asserting a named `invalid-archive` failure and removal of the temp dir it created.
- **Deliberately not changed:** `assertLinkInside` and `assertNoSymlinkParents` keep their existing
  refusals; one-link cycles still fail with the older, clearer message.

### 20 — tree digest covers type, mode and link target

- **Changed:** new `updater-digest.ts` hashes `lstat` metadata: an explicit `l`/`d`/`f` type tag,
  `mode & 0o7777` in octal, the relative name, file bytes, and for symlinks the `readlink` target.
  Enumeration uses `readdir` + `lstat`, so links are never followed. `updater-node.ts` calls
  `digestTreeAt`; both download-time and install-time digests use the same in-process function, so
  no receipt migration is needed.
- **Tests:** `updater-node.test.ts` adds "permission bits are part of the tree digest" (`chmod` must
  change the digest) and "a symlink is hashed as a link, by type, mode and target" (retargeting to a
  same-byte file must change it, a dangling link must hash without throwing, unchanged tree stable).
- **Deliberately not changed:** plain-file sha256 (the value a manifest publishes), and the
  relative-name rule proved by the existing tests.

### 23 — cap and clean abandoned downloads

- **Changed:** `createReceipts(adapter)` now owns cleanup. `MAX_OUTSTANDING_DOWNLOADS = 8`; `record`
  evicts the oldest receipt by insertion order and calls `discardTemps` on its dirs. A module-level
  hook (`beforeExit`) calls `cleanupAllReceipts()`, which disposes every live registry. `record` is
  awaited by `runDownload`, so eviction completes before the download answers.
- **Tests:** `updater-hunt21-lifecycle.test.ts` adds "the oldest unconsumed download is evicted when
  the cap is passed" (N+1 downloads, first real dir gone, newest present) and "shutdown cleanup
  discards an abandoned download's directory" (calls the same `cleanupAllReceipts` the hook calls).
- **Deliberately not changed:** `definePlugin` has no dispose hook, so shutdown cleanup is a single
  process-level hook shared by all plugin instances rather than a change to the plugin contract.
  Install still discards its own receipt's dirs after a successful swap.

## Behaviour changes

- **Breaking:** an app that enables `updater` with no `pubkey` now gets `invalid-arguments` from
  `check` and `download`, naming `updater.pubkey` and `updater.allowUnsigned: true`. Previously a
  caller-supplied URL plus matching digest was accepted. Signed apps are unaffected. This must be a
  changelog entry.
- App configs must set `updater.allowUnsigned: true` to keep digest-only updates; `UpdaterConfig` now
  declares that boolean and `validateUpdater` accepts it (and refuses any non-boolean value), so the
  opt-in reaches `createUpdaterPlugin` from `crust.config.ts`.
- After 8 successful downloads that no `install` consumes, the oldest artifact's receipt is dropped
  and its temp dirs removed; `install` on that path now answers `unverified-artifact`.
- Directory digests change value (type, mode and link target are now hashed). Receipts are made in
  the same process, so no stored digest needs migration, but any external consumer comparing the
  digest to a previously recorded one sees a different value.

## Not fixed, needs a decision

- Docs only: `site/app/docs/guides/updater/page.mdx` and
  `site/app/docs/reference/api-updater/page.mdx` still describe unsigned mode as the default and need
  the new gate stated. Config wiring is no longer deferred: `src/config/types.ts` and
  `src/config/validate-updater.ts` are updated in this lane.
- `beforeExit` covers a normal event-loop drain, not `SIGKILL`. Abrupt terminations still leave a
  temp dir; a startup sweep of a managed temp root would close that gap and needs a separate
  decision because it changes where adapters create directories.

## Gate

```
bun check <touched config, updater source and test files>
✓ No type errors in 81 files [94.47ms]
bun test <validate-updater plus the 15 updater test files>
Ran 102 tests across 16 files. [284.00ms]
bun run check:lines
check:lines  PASS  no file exceeds 200 lines under src, scripts, examples, site, templates
```
