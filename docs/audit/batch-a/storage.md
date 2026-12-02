# Verify — storage, archive and updater

Tree audited: `dca3a24` (`1b626a0` plus `709e709`, `52b55ac`, `dca3a24`). Source reading plus
`bun:sqlite`/`node:fs` probes run in a scratch dir outside the repo. No app launched, no suite run.

| # | finding | verdict | severity (mine) | decisive file:line |
|---|---|---|---|---|
| S1 | read-only bit stops row writes but not file-level side effects | confirmed | medium | `src/plugins/database.ts:152`; `src/plugins/database-readonly.ts:21` |
| S2 | the 0600 tighten leaves `-wal` and `-shm` at 0644 | confirmed | medium | `src/plugins/database-name.ts:88-95`; `src/plugins/database.ts:99-102` |
| S3 | `PRAGMA` write/bare forms and `ATTACH` are not what the SQL guard covers | confirmed but overstated | low | `src/plugins/database-sql.ts:139-169` |
| S4 | per-app scope root abandoned grants; the `709e709` migration then re-imports revoked ones | confirmed | medium | `src/plugins/fs-scope-legacy.ts:38-57` |
| S5 | Stronghold AAD change opens an old vault; the *pre-per-app-root* vault is abandoned | confirmed but overstated | low | `src/plugins/stronghold-binding.ts:108-129`; `src/plugins/stronghold.ts:79-87` |
| S6 | the digest change does not invalidate a receipt in flight | wrong | — | `src/plugins/updater-receipt.ts:61-92` |
| S7 | `fs.remove`/`stat` of the scope root itself is now refused | confirmed | low | `src/plugins/fs.ts:91-96,168-176` |
| S8 | `setRules` cannot evade the cap by accumulation; the residual cost is per-request, not per-set | confirmed but overstated | low | `src/plugins/network.ts:163`; `src/plugins/network-rules.ts:90-134` |
| S9 | `allowUnsigned` is config-only; no page path reaches it | wrong (as a page vector) | — | `src/plugins/updater-signature.ts:106-116` |
| S10 | unconsumed downloads are capped and cleaned on eviction, not on a crash | confirmed but overstated | low | `src/plugins/updater-receipt.ts:42,48-59,72-78` |
