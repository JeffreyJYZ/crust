# Website audit (lane 3)

Scope: site outside docs/** and SKILL.md. Read-only. Build and link checks run.

Summary: site builds (`bun run site:build` PASS, 71 routes) and internal links pass (`bun run check:links` PASS, 71 routes). Navigation matches the MDX route set (70 nav items + home). One stale product claim on the landing page, plus low-severity metadata and build-hygiene notes.

## Findings

### 1. Stale "compiled at launch" claim on landing page (medium)
- Location: `site/app/(home)/page.mdx:24-27`
- Claim: "No native build step. The only C is one file compiled at launch by the TinyCC inside Bun. There is no cargo, no Xcode project, no bottle to match to your machine."
- Actual: `README.md` and `site/app/docs/reference/platforms/page.mdx:16,22` state a prebuilt shim loads first (beside the binary, project dist/native, or the crust package), and TinyCC compiles only when none is present. AGENTS.md notes prebuilt shims shipped from 0.2.6 and calls the old "compiles at launch" wording stale.
- Impact: landing contradicts README and platforms page; readers expect no prebuilt artifact.
- Suggested fix: replace the bullet with README wording: "A prebuilt C shim ships beside the binary; only when none is present does the TinyCC inside Bun compile it at launch."

### 2. Landing tagline scopes product to macOS only (low)
- Location: `site/app/(home)/page.mdx:3-4` and `site/app/layout.tsx:6`
- Claim: "macOS apps from Bun and the system WebView." / description "macOS desktop apps from Bun and the system WebView."
- Actual: `site/app/docs/reference/platforms/page.mdx:1-3` documents macOS, Linux and Windows as proven; README lists macOS/Linux/Windows.
- Impact: first impression understates supported platforms.
- Suggested fix: broaden to "Desktop apps from Bun and the system WebView (macOS, Linux, Windows)."

### 3. No per-page metadata or social preview tags (low)
- Location: `site/app/layout.tsx:5-8`
- Claim/expectation: site metadata for sharing.
- Actual: only root `title` and `description`; no `openGraph`, `twitter`, `canonical`, or per-route metadata. Only `site/app/layout.tsx` exports metadata (`rg` confirms one file).
- Impact: link previews lack image/title per page; SEO weaker.
- Suggested fix: add OpenGraph/Twitter metadata in root layout and per-page where useful.

### 4. Next.js workspace-root inference warning during build (low)
- Location: build output; cause `bun.lock` at repo root plus `site/bun.lock`
- Evidence: `bun run site:build` prints "Next.js inferred your workspace root, but it may not be correct."
- Impact: noisy build; potential wrong file tracing. Not user-visible.
- Suggested fix: set `outputFileTracingRoot` in `site/next.config.ts` or remove the stray root lockfile.

### 5. No sitemap or robots.txt (low)
- Location: `site/public/` contains only `SKILL.md`; no `sitemap.xml`/`robots.txt`.
- Impact: crawlers rely on links only. Optional.
- Suggested fix: add generated sitemap if desired; not required.

## Verified OK
- Site build passes (`bun run site:build`): 71 static routes.
- Internal links pass (`bun run check:links`): 71 routes, all resolve.
- Navigation and route set match (70 nav items + home; no orphans).
- Footer `jyz.land` backlink present in root layout and global-error.
- Dark/light theme via `prefers-color-scheme` in `globals.css`.
- External image URLs in `guides/wrap/page.mdx` return 200 (window-dark.png, window-light.png).
- `site/public/SKILL.md` is lane 2 scope.

## Verification coverage
Inspected: site/app layout, home page, components, styles, metadata, public assets, nav, build and link-check output. Did not modify any file. Did not run full crust gate. Could not verify live deployed site or external SEO; only local build.