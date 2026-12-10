# Startup: the first document loaded inline

Measured 2026-12-08 in the worktree `~/dev/worktrees/crust/startup-inline`, branch
`perf/startup-inline`, on top of `origin/main` (`97a7f3ef`).

## The question

The floor prototype reaches 2 to 9 ms of crust overhead over bare AppKit while the product
reads about 184.5 ms p50 over bare, and the evidence pointed at the largest remaining
difference being the first document: the product fetches it over loopback HTTP through the
bridge, while the floor loads a page into the webview directly. This lane built the inline
transport and measured it paired against the HTTP one.

## The mechanism

- `src/bridge/server/document.ts` is the document assembly, factored out of the route:
  `documentContent` builds the injected HTML and its policy once, `documentResponse` serves it
  with the policy as a header, `inlineDocument` moves that policy into meta tags, and
  `documentRoute` keeps the HTTP route's token gate byte for byte as it was.
- `src/bridge/server.ts` exposes `documentFor(url)` on the bridge handle. It refuses any URL not
  on the bridge origin or not `/` or `/index.html`, builds the same document, and swaps the
  seed token for a freshly minted document token bound to the URL's window label, which is the
  same mint the route's 302 performs.
- `src/app-windows.ts`: `windowLoadOptions` adds `documentHtml` to the create options when the
  bridge can build one and no `dev.url` is set; `openWindows` uses it. A dev-server page, a
  bridge without the builder, or the `CRUST_INLINE_DOCUMENT=0` switch keeps the plain URL load.
- `src/app-types.ts`: `WindowOptions.documentHtml`, optional. A platform that ignores it loads
  `url`, which is still the same document over the bridge.
- `src/platform/darwin/window-create.ts` and `window-load.ts`: the inline load is tried first
  (`-loadHTMLString:baseURL:`), and the same URL over HTTP is the fallback.
- `src/platform/darwin/shim/webview_load.c`: the native call, split from `webview.c` at the
  line cap. It refuses when the selector is absent, so the fallback is the old path unchanged.

## Security

The document route's token requirement is not weakened. For the first document:

- No HTTP request is made for it, so there is no request to gate. The HTML goes from the app's
  own bridge state (an embedded asset or the app's own file) straight into its own webview.
- Its base URL carries a document token minted from the same ledger, bound to the window label,
  never the process seed, so the page cannot mint a document for a label it names.
- `/` still answers 401 without a token, an invoke still needs an issued token, the event
  stream still accepts only an issued token, and assets stay token-free exactly as today.
- The HTML never carries the token, asserted in `document-load.test.ts`.
- The one policy difference: response headers cannot travel with `loadHTMLString`, so the CSP
  and the referrer policy are injected as meta tags. `frame-ancestors` is dropped because CSP3
  ignores it in meta and a top-level webview document cannot be framed. The test asserts the
  meta policy equals the header policy minus that directive, and a runtime-injected inline
  script was refused by it in a real window.
- AX is unchanged by construction: same webview, same window, same DOM, and nothing in the load
  path touches the accessibility tree. The AX proof is the parity e2e, not run here (below).

## Paired timing

`bun scripts/perf/startup-app.ts measure --label startup-inline-ab-<arm>-<n>`, the real
`startApp` fixture whose window sits on a Space no display shows and is never activated. The
arms alternate, and the order flips every round. Fourteen pairs; pairs 1 to 5 and 8 to 12 are
clean, with every load reading under 2.0, and 6, 7, 13, 14 are excluded because an end reading
crossed 2.0. Samples are committed under `docs/reviews/perf/startup/startup-inline-ab-*.json`.

| Pair | document-served delta (inline minus HTTP) | first-frame delta |
|---:|---:|---:|
| 1 | -18 | +42 |
| 2 | -34 | +30 |
| 3 | -30 | +19 |
| 4 | -30 | +1 |
| 5 | -52 | -21 |
| 8 | -25 | +40 |
| 9 | -37 | +29 |
| 10 | -33 | +18 |
| 11 | -32 | 0 |
| 12 | -26 | +24 |

Over the ten clean pairs: document-served (the first authored page script) mean -31.7 ms,
median -31, sd 8.9. First frame mean +18.2 ms, median +21.5, sd 19.7, t 2.9, and 9 of 10 pairs
are positive. p50 per arm: document-served 497.4 inline against 529.7 HTTP, first frame 554.3
inline against 529.7 HTTP.

**Verdict: not a startup win.** The inline load serves the document about 32 ms earlier and
reaches first frame no earlier, with a point estimate 18 ms later. The first-frame wait simply
moves into the gap between the document and the first rAF (inline navigates at 497 and frames
at 554, HTTP does both at 530), which is consistent with the first frame being gated by
WebKit's compositor warm-up: the HTTP round trip was overlapping that warm-up, not adding to
it. Whatever the remaining overhead over bare is, it is not the document transport. The branch
keeps the complete implementation for the record, and it should not be merged.

## Behaviour proofs

- A real window on a hidden Space, never activated, loaded the inline document and reported:
  origin is the bridge origin, a relative script and stylesheet loaded, a missing asset was
  refused with 401, a runtime-injected inline script was refused by the policy, an SSE event
  arrived, and two invoke round trips completed. The same probe with `CRUST_INLINE_DOCUMENT=0`
  reported every one of those identically, with only `inlineUsed` false.
- The wrapped-offline shape, a bundled site under `public/site` opened in the browser surface
  and driven through `testing`: ready, open, click, navigation to `/site/item?id=1`, the body
  names the path, and no unauthorized envelope leaked.
- The parity e2e app was not launched. The owner's standing rule forbids e2e locally, and its
  notification proof can raise an OS permission prompt. The parity surfaces this change can
  affect, origin, token, CSP, relative assets, invoke and SSE, are the ones proved in both
  arms above.

## Gates

- `bun check`: no type errors in 1,767 files.
- `bun run check:lines`: PASS, no file exceeds 200 lines.
- Bridge, window and app tests: 329 pass, 0 fail, across 62 files.
- Not run, the owner is at the machine: the full suite and every e2e.
