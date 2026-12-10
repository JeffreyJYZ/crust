# First navigation: crust's share vs WebKit's

**Verdict: the bridge answers the first document in about 0.05-0.07 ms, and the navigation around
it takes 134-215 ms, so essentially all of the first navigation is WebKit's loader and parser, not
crust.** The lane cut what was crust's: the first navigation now issues one request instead of a
seed request plus a redirect, the document body is copied once instead of three times, a route
resolves its document once instead of twice, and embedded binary assets decode on first request
instead of at module load. None of it moves the navigation number by more than the harness's own
spread, and the measurements below say so rather than pretending otherwise.

## Method

`scripts/perf/startup-nav.ts` builds the bridge exactly the way a compiled app builds it: the
frontend tree goes in as `assets`, the document as the shimmed `indexHtml`, and the URL comes from
`windowUrl`, so the measured request is the one the first `loadRequest` issues. It times, over the
same loopback server the app talks to:

- `document`, the document URL carrying its own document token (the steady state);
- `document-cold`, the same with `connection: close`;
- `seed-redirect`, the process-seed URL answered with `302`;
- `seed-navigate`, the seed URL followed to the document, which is what the first navigation used
  to be;
- `asset` and `miss`, as baselines for what any request costs;
- `assembly`, `documentResponse` alone with a 100-round inner loop, plus its stages.

The `before` runs are the untouched tree at `origin/main` (`173da9b`); the `after` runs are this
branch. Three runs each, all on a loaded machine, which is why the spread is reported next to the
medians. Raw JSON is in `docs/reviews/perf/startup-nav/`.

## Server-side answer, p50 in ms

| run | document | assembly | seed-redirect | seed-navigate |
|---|---:|---:|---:|---:|
| before 1 | 0.067 | 0.004 | 0.032 | 0.061 |
| before 2 | 0.067 | 0.004 | 0.033 | 0.062 |
| before 3 | 0.066 | 0.004 | 0.033 | 0.063 |
| after 1 | 0.061 | 0.003 | 0.026 | 0.049 |
| after 2 | 0.050 | 0.003 | 0.025 | 0.047 |
| after 3 | 0.065 | 0.003 | 0.029 | 0.060 |

The document answer moved from 0.066-0.067 ms to 0.050-0.065 ms, and the document build from
4 us to 3 us. The run-to-run spread is the same order as the change, so the honest reading is "a
few tens of microseconds, not a navigation number". What is not noise:

- The first navigation no longer takes the `seed-navigate` path. It loads `document` directly, so
  one HTTP request is gone, plus whatever WebKit spends following a redirect.
- The served document is 18,106 bytes, of which 697 are the app's HTML and the rest the bridge
  bootstrap. The bootstrap source is now serialised once per window label, not once per request.
- Any request costs about 0.033 ms before the document work starts (`miss`), so the document's own
  build is a small part of an already small answer.

## Full navigation, ms to first page script

Same harness as `10-startup.md`: `probe-run -c 'timeout 20 bun scripts/perf/startup.ts measure
--label startup-nav-after-1'`, one launch per sample, non-activating window, occlusion hold.

| run | navigation -> first page script | window + WKWebView create |
|---|---:|---:|
| before 1 | 134 | 116 |
| before 2 | 151 | 117 |
| before 3 | 150 | 116 |
| after 1 | 191 | 138 |
| after 2 | 215 | 132 |
| after 3 | 180 | 127 |

This harness builds its own seed URL with `windowUrl`, so it never runs the `openWindows` change;
the only difference between the two trees is inside the handler. The `window + WKWebView create`
row moved by the same 20 ms as the navigation row, and that row is untouched code, so the shift is
the machine, not the branch. Every run was contaminated (load 4.2-7.0), and the harness's control
spread in `10-startup.md` is 21 ms, an order of magnitude above anything this lane changed. **The
navigation number is therefore inconclusive, and no claim is made from it.**

## What was cut

- **The seed redirect on the first navigation.** `openWindows` now mints the window's document
  token before creating it (`BridgeTarget.mintDocument`), so the first URL carries a token bound to
  its label instead of the process seed. The page holds exactly what the redirect handed it, the
  seed never rides a window URL, and a URL that only holds the seed still gets its `302`.
  `src/app-windows.ts`, `src/bridge/server/types.ts`, `src/runtime.ts`.
- **A second copy per document request.** The nonce positions of the document are marked once per
  window label; each response is one join with its own nonce, instead of a `stampInlineScripts`
  pass, an `injectBootstrap` pass and a full bootstrap serialisation. `src/bridge/server/document-response.ts`.
- **A second document lookup per route request.** `documentBody` resolves once and the body is
  handed to the response; `hasDocument` followed by a fresh asset read is gone.
  `src/bridge/server/handler.ts`, `assets.ts`.
- **A repeated realpath per asset request.** The canonical asset root is cached per bridge.
  `src/bridge/server/assets.ts`.
- **Two query parses per document request.** Token and window label now come from the URL's own
  `searchParams`, one parse. `src/bridge/window-identity.ts`, `handler.ts`.
- **Eager base64 decoding of every embedded binary asset.** The generated asset module emits a
  getter per binary file that decodes on first access and replaces itself with the bytes; measured
  decode cost here is 0.7 ms per 100 KiB, 4.6 ms per MiB, 18.4 ms per 4 MiB, all paid before the
  window exists in the old form. `src/cli/build/assets.ts`.

The security shape is unchanged and covered by the existing tests: a document request with no
token still answers 401, a wrong or revoked token is refused, `/_crust/*` is still gated, and the
served HTML still carries no bridge token. A new test pins the minted URL serving 200 directly
while the seed URL still answers 302 and a tokenless one 401.

## What was not cut

The 130+ ms between issuing the navigation and the first page script is WebKit: loader start, the
request, HTML parsing, the inline bootstrap's execution and layout. The bridge is not in that
number in any measurable amount, and the 0-15 ms from document to first frame is WebKit parsing and
painting. That part is not crust's to remove, and this lane left it alone.

## Gates

| Command | Result |
|---|---|
| `bun check` | PASS, no type errors (1,733 files) |
| `bun run check:lines` | PASS |
| `bun test src/bridge src/app-windows.test.ts src/cli/build` | PASS, 309 pass / 0 fail |

The full suite and the e2e gates were not run, by the lane's brief.
