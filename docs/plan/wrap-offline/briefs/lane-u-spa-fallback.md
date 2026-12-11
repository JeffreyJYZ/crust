# Lane U: SPA fallback in the bridge, without swallowing asset 404s

Part of `--site` (`docs/plan/wrap-offline/site-mode.md`). A client-side route the crawl never saw
asks the bridge for a path that does not exist, and today that is a refusal, so in-app navigation dies.

## Required behaviour

- When the request's `Accept` header includes `text/html`, and the path is not an existing file, serve
  the configured entry document instead of a refusal.
- When the request accepts only JavaScript, CSS, JSON, an image or a font, keep the refusal and keep
  it named: a missing asset must not silently become HTML, because that turns one 404 into a broken
  page with no error.
- Off by default. On only when the app config asks for it, so a normal crust app keeps strict serving.
- The fallback must respect the same origin and traversal rules as the normal path: no `..`, no
  absolute escapes, no serving outside `public/`.

## Config

Add the smallest thing that expresses it, for example a `browser` field naming the entry used as the
fallback (`null` or absent means off), and document it on the config reference page. `--site` will set
it when it lands; this lane does not implement `--site` itself.

## Tests

1. `Accept: text/html` on a missing path returns the entry document with 200.
2. `Accept: application/javascript` on the same path returns the refusal, not HTML.
3. Existing files still serve unchanged.
4. `../` and encoded traversal still refused.
5. Fallback off when the config does not ask for it.

## Rules

- Own the serving code and its tests, plus the one config reference page.
- Do not touch `src/cli/wrap-bundle*`, `wrap-refs.ts`, `wrap-rewrite.ts`, or `templates/wrap/public`.
- One tree, no worktree. No sleep, no sed, no python3, no force-push, no tag or release.
- `bun check` and `bun run check:lines` pass. Open a PR with `--body-file` from a scratch file and
  report the five test outcomes and the PR URL.