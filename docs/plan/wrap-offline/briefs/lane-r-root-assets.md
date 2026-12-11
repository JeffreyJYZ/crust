# Lane R: make the offline bundle answer runtime root-absolute requests

Measured failure, `crust dev` on the regenerated neal.fun app:

```
window  main created 1100x720, app.ready, activate        the crust window is fine
WARN bridge bridge.refuse bridge refused: token (/_nuxt/static/1796836700/manifest.js)
WARN bridge bridge.refuse bridge refused: token (/cdn-cgi/challenge-platform/scripts/jsd/main.js)
```

So the document loads from `public/site/battle-draw/index.html`, but its JavaScript asks for
`/_nuxt/...` at the bridge root at runtime, which nothing serves, so a Nuxt SPA never hydrates and
the page looks blank. Static rewriting cannot fix that, because the path is computed in JS.

## Required behaviour

Mirror *root-absolute* references at the bridge root, and keep *relative* references next to the
document:

- an asset referenced as `/x/y.js` is written to `public/x/y.js` and served at `/x/y.js`, so both
  static `src="/x/y.js"` and runtime `fetch("/x/y.js")` resolve
- an asset referenced relatively (`./logo.svg`, `img/a.png`) keeps today's location under
  `public/site/<entry dir>/...`
- the entry document stays at `public/site/<path>/index.html`
- the rewrite step must stop prefixing root-absolute references with `/site`, since they now live at
  the root; relative references need no rewriting and must not be prefixed either

Watch the collisions: a root-absolute asset and the chrome's own `public/index.html`, `app.js`,
`chrome.js` share one tree, so a bundle path that would overwrite a scaffold file is refused and
named in the notes rather than silently clobbering it.

## Scope

- `src/cli/wrap-bundle.ts`, `wrap-bundle-assets.ts`, `wrap-refs.ts`, `wrap-rewrite.ts` and their tests
- `templates/wrap/**` only if the chrome's start URL must change
- docs: the wrap section of `site/public/SKILL.md` and any wrap guide under `site/app/docs`

## Proof

1. Unit tests for both placements, the two-pass CSS case, and the collision refusal.
2. Rebuild and re-run the repro: `crust wrap --offline https://neal.fun/battle-draw` in a scratch
   dir, `crust dev`, and show the log has no `bridge.refuse` for `/_nuxt/...` and that the page's
   `manifest.js` answers 200 from the bridge.
3. Report the file layout before and after.

## Rules

- One tree, no worktree. No sleep, no sed, no python3, no force-push.
- `bun check`, `bun run check:lines`, and the wrap tests must pass.
- Do not tag, release or merge. Open a PR with `--body-file` from a scratch file and report it.