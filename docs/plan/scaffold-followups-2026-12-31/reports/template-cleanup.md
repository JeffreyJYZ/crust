# template-cleanup report

## Changes
- Removed `process.exit(1)` from all template `main.ts` and example entries; replaced tail with `void main();` (verified Bun exits 1 on unhandled rejection).
- Normalized padded console logs to plain messages (`greet: ...`, `window open`, `window closed; quitting`, `plugin: ...`); added ready handler to `templates/next/main.ts`.
- Added concise security comments in every template `crust.config.ts` (including wrap).
- Updated scripts/e2e.ts, e2e-dev.ts, first-run.ts, dev-binary/fixture.ts, dev-react/fixture.ts regexes/includes to new messages.
- Updated scripts/release/template-frameworks.test.ts assertion from `process.exit(1);` to `void main();`.

## Verification
- `rg process\. templates/*/main.ts examples/...` no matches.
- No top-level await.
- `bun test scripts/release/template-frameworks.test.ts scripts/release/template-security.test.ts`: 21 pass, 0 fail.
- void main exit test: exit=1 on thrown error.

## Commands run
- bun test scripts/release/template-frameworks.test.ts scripts/release/template-security.test.ts
- bun run (temp) void main verification
