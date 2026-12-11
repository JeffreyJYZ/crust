# `--site`: wrapping more than one page

Owner decision, 2026-12-11: implement whole-site wrapping as a real feature with caps, not a flag
smuggled into the single-page path.

## Command

```
crust wrap <url> --site [--depth N] [--max-pages N] [--max-bytes N] [--offline]
```

`--site` implies offline bundling: a site that still needs the network is not wrapped. Refuse `--site`
without an http(s) document URL, and refuse `--capture` without `--site`.

## Crawl

- Start at the given URL. Discover links from each bundled document: `<a href>` and `<area href>`,
  resolved against the page they appear in.
- Same origin only. Skip fragments, `mailto:`, `tel:`, `javascript:`, and anything that is not
  http(s). External links are counted and named as skipped, never fetched.
- Depth default 1 (the given page plus pages it links to), `--depth` raises it. Page cap default 50,
  `--max-pages` overrides. Total byte cap default 64 MiB, `--max-bytes` overrides.
- A page reached twice is fetched once, keyed by URL without the fragment. Query strings are kept as
  distinct keys but capped like any other page.
- Each page is written the way the single-page path writes one: `<path>/index.html` for a path that
  names a directory, its own filename otherwise, in the same tree as the assets.

## Report

One table, always printed on success:

```
pages     N written, M skipped (depth, cap, non-html, error)
assets    N written, bytes
skipped   every external host by name, every cap that bit, every non-2xx page
```

A run that bundles zero pages fails, the way zero assets already fails.

## SPA fallback

A client-side route that was never crawled asks the bridge for a path that does not exist. When the
request accepts `text/html` and the path is not an asset, serve the entry shell rather than a
refusal, so in-app navigation works. Never fall back for a request that accepts only JavaScript, CSS,
JSON or an image: a missing asset must stay a named 404, not a shell that breaks the page silently.
Fallback is on for `--site` bundles and off otherwise.

## Runtime capture

`--capture` runs the built page in an offscreen webview once, reads
`performance.getEntriesByType("resource")` and fetches every URL the page actually asked for that the
crawl missed. It is opt-in, because it executes third-party JavaScript at wrap time, and it is bounded
by the same byte cap.

## Non-goals, stated rather than implied

- POST, SSE and WebSocket traffic is not replayed; a site that needs them is not offline-safe, and the
  report says so when such a request is seen during `--capture`.
- Authentication and per-user content are not captured.
- A crawled page is a snapshot: timestamps, A/B variants and personalisation belong to that run.