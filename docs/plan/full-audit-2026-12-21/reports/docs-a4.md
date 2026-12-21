# Docs audit: Lane 4

## Coverage
- site/app/docs/guides/opener-and-os/page.mdx: inspected
- site/app/docs/guides/package-formats/page.mdx: inspected
- site/app/docs/guides/package/page.mdx: inspected
- site/app/docs/guides/performance/page.mdx: inspected
- site/app/docs/guides/permissions/page.mdx: inspected
- site/app/docs/guides/power/page.mdx: inspected
- site/app/docs/guides/preview/page.mdx: inspected
- site/app/docs/guides/pty/page.mdx: inspected
- site/app/docs/guides/release/page.mdx: inspected

## Findings

### F1 (low) opener-and-os os.info example omits fields the source returns
- File: site/app/docs/guides/opener-and-os/page.mdx:44
- Claim: example result `{ ok: true, platform, arch, hostname, version, appVersion }`.
- Actual: src/plugins/os.ts:11-30 returns also `family`, `exeExtension`, `uptime`.
- Impact: readers copying the shape miss fields.
- Fix: include `family`, `exeExtension`, `uptime` in example and table.

### F2 (low) performance perf record app root accepts Contents/Resources/index.html too
- File: site/app/docs/guides/performance/page.mdx:121
- Claim: bundle root requires `Contents/Resources/public/index.html`.
- Actual: src/cli/perf/app-root.ts:32-40 also accepts `Contents/Resources/index.html`.
- Impact: minor understatement of accepted roots.
- Fix: mention both.

### F3 (info) release page references bunx crust package --format dmg
- File: site/app/docs/guides/release/page.mdx:18
- Verified: src/cli/commands.ts registers package; help confirms. No mismatch.

## Unverified
- None material. Full gate not run.