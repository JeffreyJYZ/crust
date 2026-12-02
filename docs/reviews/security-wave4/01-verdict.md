# Verdict — wave 4 review, verified

Verified against `main` at `eef278f` by six read-only lanes. Reports: `verify-bridge.md`,
`verify-nav.md`, `verify-process.md`, `verify-packaging.md`, `verify-updater.md`, `verify-data.md`.
Counts: **23 confirmed, 8 confirmed-but-overstated, 1 wrong, 0 already fixed**. The author's own
retraction of 7 is correct.

| # | Claim, short | Verdict | Severity | Decision |
| --- | --- | --- | --- | --- |
| 1 | relative create base URL can be foreign, token leaks | confirmed (macOS), unprovable (Win/Linux) | high | fix all three adapters |
| 2 | sidecar output unbounded | overstated | low | fix the reader side |
| 3 | stderr indistinguishable from stdout | confirmed | low | fix |
| 4 | sidecar gets no cwd | confirmed | low | fix |
| 5 | package formats not host-checked | confirmed | low | fix |
| 6 | binding filename mismatch | confirmed | low | fix |
| 7 | vanilla scaffold unrestricted | **wrong** | — | close |
| 8 | updater authenticates bytes, not publisher | confirmed | **high** | fix |
| 9 | `clipboard.writeImage` unreachable over JSON | overstated | low | fix (functional) |
| 10 | filesystem scope shared between apps | confirmed | low | fix |
| 11 | children inherit the rest of the environment | confirmed | medium | fix |
| 12 | 32-slot download accounting can lose a download | confirmed | medium | fix |
| 13 | macOS reservation set never pruned | confirmed | low | fix |
| 14 | events not scoped to a window | confirmed | medium | fix |
| 15 | window commands authorised by caller, not target | confirmed | medium | fix |
| 16 | close does not revoke the token | overstated | medium | fix the revoke |
| 17 | asset route follows symlinks out of root | confirmed | medium | fix |
| 18 | inflate past the declared budget | confirmed | medium | fix |
| 19 | symlink cycles in an archive | overstated | medium | fix branched cycles |
| 20 | tree digest omits type and mode | confirmed | medium | fix |
| 21 | stronghold ciphertext not bound to its key | confirmed | medium | fix |
| 22 | descendants outlive the direct child | confirmed | medium | fix |
| 23 | unconsumed downloads accumulate | confirmed | medium | fix |
| 24 | shell output can wait forever | overstated | low | add a ceiling |
| 25 | SQLite BLOB not revived | overstated | low | fix (functional) |
| 26 | `installed = true` before install succeeds | confirmed | low | fix |
| 27 | scrubbed reload 401s | confirmed | medium | fix (functional break) |
| 28 | navigation listeners accumulate | overstated | low | fix |
| 29 | surfaces cleaned up lazily | confirmed | low | fix |
| 31 | surface ownership survives label reuse | confirmed | medium | fix |
| 32 | no aggregate in-flight limit | confirmed | medium | fix |
| 33 | dev handshake file survives the scrub | overstated | medium | fix |

## Where the review was weakest

Its severities ran high on two items and low on one. 16 was called High and depends on a page reading its
own URL, which macOS does not permit; 33 was called High and is dev-only and grant-gated. Conversely 32
(capability checked *after* the body is buffered) and 27 (a reload 401s the document) were not highs in its
table and matter more in practice — 27 breaks an ordinary user action with no attacker involved.

Its most valuable single observation is the composition in 8: an optional `pubkey` plus an allow-all
capability default means "any page may install a build it chose". Neither half is a bug on its own; the pair
is the finding.

## Fix waves

Six lanes, disjoint files, one tree at `eef278f`:

1. **bridge** — 14 scoped events, 15 target authority, 16 revoke on close, 27 reload credential, 32 admission
   limit. Files: `src/bridge/**`, `src/plugins/window.ts`.
2. **nav** — 1 base-URL origin check across three adapters, 28 listener lifecycle, 29 teardown, 31 instance
   identity. Files: `src/platform/**` adapters, `src/plugins/browser*/navigation*`.
3. **process** — 2, 3, 4, 11, 12, 13, 22, 24, 26, 33. Files: `src/plugins/shell*`, `sidecar*`, `downloads*`,
   `src/platform/darwin/downloads*`, the downloads shim.
4. **updater** — 8, 18, 19, 20, 23. Files: `src/plugins/updater*`, archive/symlink helpers.
5. **data** — 9, 10, 17, 21, 25. Files: `src/bridge/client/**`, `src/bridge/server/assets.ts`,
   `src/plugins/stronghold*`, `src/runtime-*scope*`, database plugin.
6. **packaging** — 5, 6. Files: `src/cli/package*`, `src/cli/build/**extension*`, `scripts/e2e-native*`.

Items needing a decision rather than a patch: 8 (must a pinned key become mandatory when the updater is
enabled?) and 14 (are app-wide events intentional, or does the route take a label?). Both are answered in the
lane briefs and must reach the changelog as behaviour changes, not as fixes.
