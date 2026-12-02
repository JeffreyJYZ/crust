# Fix — docs and changelog (findings F, G, H, I, J, K, L, M)

Tree: `batch/a` detached at `1b626a0`. Owned: `site/**` and `CHANGELOG.md` (plus `SKILL.md`, a
symlink to `site/public/SKILL.md`). No commit, push or GUI.

## Finding → change

- **F — sidecar guide.** `guides/sidecar/page.mdx`: the `sidecar-stdout` row now lists
  `{ id, name, text, stream }` and the "no stream field" paragraph is replaced with what the field
  is for, plus the 500-line ring, the 8192-character line split, the bounded post-exit window, the
  window scoping and `spawn`'s cwd.
- **G — config reference.** `reference/config/page.mdx`: `envPassthrough` row added to `shell` and
  `pty`, with a paragraph stating the explicit ten-variable base and the three scrubbed secrets; a
  new `## sidecar` section carries `sidecar.envPassthrough`. `updater` gains an `allowUnsigned` row
  and the "a key is required unless the app opts out" rule. `SKILL.md` gains a `shell`/`sidecar`/`pty`
  section and the `updater.pubkey`-or-`allowUnsigned` line in the narrowing list.
- **H — `too-many-requests`.** Cod/HTTP/message rows in `reference/errors/page.mdx` (429, 32 per
  token / 48 bridge-wide / 40 ms), a paragraph separating it from a capability refusal, and the code
  added to `SKILL.md`'s failure-code list.
- **I — package formats.** `guides/package-formats/page.mdx` now says `--format` accepts only the
  host's own format and a foreign one is a usage error; "defaults to `dmg`" is corrected to the
  host's format. `SKILL.md`'s CLI row matches.
- **J — database.** `guides/database/page.mdx` gains a "`query` and `get` cannot write" section: the
  read-only bit, `INSERT … RETURNING` / writing CTE refused, `exec` as the route out, and that it
  applies on a writable handle too.
- **K — `CHANGELOG.md`.** New `## [0.2.33]` section: 24 **Fixed** entries and 6 **Changed** entries,
  with every observable behaviour change marked **Breaking** — window targets, event scoping, the
  updater's unsigned mode, child environments, database write refusals and file mode, fs symlink
  semantics, package formats, the digest format, the scope root, and the download and rule caps.
  Written from `git show 1b626a0 --stat`, the commit body and the ten reports in
  `docs/plan/security-wave4/`.
- **L — `window:manage`.** `guides/window/page.mdx` gains a "Targeting another window needs
  `window:manage`" section with the refusal text and the exemptions; `guides/permissions/page.mdx`
  adds the action to its table; `SKILL.md`'s grant note names it.
- **M — `ctx.owner`.** `guides/extensions/page.mdx` gains "The handler context" contrasting `owner`
  with the spoofable `window`; `reference/api-window/page.mdx` names `ctx.owner` in the `label`
  paragraph.

## Tree is not the commit

The working tree carries uncommitted sibling edits that fix findings **A**, **B** and **D**, and
those change what ships. Docs describe the working tree, verified by reading the source:

- `src/runtime-native-options.ts` — `sidecar: config.sidecar` is now forwarded, so
  `sidecar.envPassthrough` works and the reference documents it as working, not inert.
- `src/plugins/downloads-emitters.ts` + `downloads.ts` — each download binds the `ctx` that started
  it, so `download:*` scoping is documented as fixed.
- `src/plugins/fs-scope-legacy.ts` — the shared `scope.json` is merged into the per-app store once
  behind a marker, so the changelog says copied-and-logged rather than silently lost.
- `src/bridge/server/window-target.ts` — `FOREIGN_TARGETED` covers `navigation.*`, `positioner.*` and
  `findinpage.*`, so the docs say every command naming a window.

Read `1b626a0` alone and each of those four statements is false, so this note exists to keep the
discrepancy visible if the tree is reset to the commit.

## Verification

```
bun run site:build   PASS  65 routes
bun run check:links  PASS  65 routes, every internal link resolves
bun run skill:check  PASS  SKILL.md command table is current
```

`bun run check:lines` reports two files over 200 — `src/plugins/downloads.ts` (218) and
`src/plugins/browser.ts` (208) — both sibling lanes' working-tree edits, neither mine. Every file
touched here is under the cap; `reference/config/page.mdx` is 198.
