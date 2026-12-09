# 24: startup transport, from navigation issue to first page script

Read-only reading of `origin/main`. Nothing measured or launched. Two shapes traced: the `bridge-static`
budget arm behind `webview-to-bridge`, and a shipped darwin app. Arm spec
`scripts/perf/startup-bare-arms.ts:51-52` (flags 32, bridge on, URL load) against `webview-only`
(flags 32, bridge off, inline, line 51), adjacent in `SEGMENT_CHAIN` (`scripts/perf/startup-budget-arms-intermediate.ts:40`).

## The ordered critical path

1. The bridge exists before the navigation. `startBridge` binds `Bun.serve` synchronously on loopback
   and returns the real port (`src/bridge/server.ts:99-112`). The bare driver opens it before creating
   the webview (`scripts/perf/startup-bare.ts:56-68`); a shipped app opens it in `startBridgeFor`
   (`src/runtime.ts:83-138`). Port: bare arm passes `0`, OS-assigned (`scripts/perf/startup-bare.ts:60`,
   `src/bridge/server.ts:49,107`). Shipped app: stable port from `app.id`, 45000 plus hash mod 4000,
   walk up 20, then ephemeral (`src/runtime-host.ts:23-30`, `src/runtime.ts:96-113`). Host is the literal
   `127.0.0.1` (`src/bridge/server/cors.ts:16`): no DNS, no TLS.
2. The host builds one absolute URL with seed token and window label (`src/app-windows.ts:42-43`);
   the bare arm builds the same by hand (`scripts/perf/startup-bare.ts:106-111`). No probe or health
   fetch precedes it: the driver goes straight to the load (`scripts/perf/startup-bare.ts:102-112`).
3. Native, same process: `shim_webview_load` builds `NSString`/`NSURL`/`NSURLRequest` in C and sends
   `-loadRequest:` (`src/platform/darwin/shim/webview.c:56-77`); bare equivalent `bare_load_url`
   (`scripts/perf/startup-bare.c:168-175`). The inline arm instead sends the string to
   `loadHTMLString:baseURL:` (`scripts/perf/startup-bare.c:163-166`). A shipped app first installs two
   document-start user scripts (`src/platform/darwin/window-create.ts:165-171`,
   `src/platform/darwin/content-world.ts:63-88`); the bare arm's flag 2 is off
   (`scripts/perf/startup-budget-intermediate.test.ts:79-81`).
4. WebKit, out of process: the navigation crosses to the web content process, and an `http://` fetch
   goes through the networking stack. Whether that process attaches at webview creation or at this
   first URL load cannot be settled by reading this repo (see networking section below).
5. First loopback request, serial: `GET /?token=<seed>&window=<label>`. Seed token plus no `Origin`
   mints a per-document token and answers `302`, absolute `Location`, empty body
   (`src/bridge/server/handler.ts:73-84`). The mint is one `crypto.randomUUID()` plus a ledger insert
   (`src/bridge/server/document-tokens.ts:67-74`).
6. Second loopback request, serial: WebKit follows the redirect with the document token, which is not
   a seed, so the handler serves (`src/bridge/server/handler.ts:85-91`). One navigation is two document
   requests on every seed-token path: shipped configured windows and the bare arm both navigate with
   the seed (`src/app-windows.ts:42-43`, `scripts/perf/startup-bare.ts:110`). Page-created and dev
   windows mint host-side first and skip this step (`src/bridge/server/window-create-policy.ts:57-59`,
   `src/runtime-host.ts:83-89`).
7. The second request runs on the app JS thread (`Bun.serve` is in-process, `src/bridge/server.ts:99-105`).
   `documentResponse` picks the HTML, draws a nonce, stamps inline scripts, serialises the crust
   bootstrap and injects it before `</head>` (`src/bridge/server/assets.ts:154-190`,
   `src/bridge/server/csp.ts:33-35,67-72`, `src/bridge/client/bootstrap.ts:71-74`). Bare arm: the HTML is
   re-read from its temp root per response (`scripts/perf/startup-bare.ts:54-61`,
   `src/bridge/server/assets.ts:55-66,154-159`). Built app: the `indexHtml` snapshot read at startup,
   invoke shim already spliced in (`src/runtime.ts:103-105`, `src/runtime-shim.ts:22-27`), unless the
   dev reload signal forces a fresh disk read (`src/bridge/server/assets.ts:150-159`).
8. Shipped app only, no network: document-start user scripts run before document scripts. The isolated
   half reads the token from `location.search` and scrubs it from the shared URL; the page half only
   defines `window.crustInvoke` (`src/platform/darwin/content-world-isolated-source.ts:26-35`,
   `src/platform/darwin/content-world-source.ts:29-62`).
9. The parser executes the injected bootstrap at the end of the head, before body scripts, installing
   `window.crust` and calling `connect()` (`src/bridge/client/install.ts:193-197`). The crust runtime
   rides inside the document response, not a separate fetch. Bare arm (no content world): `connect()`
   opens the events `EventSource` here (`src/bridge/client/invoke.ts:171-190`). Shipped darwin: the page
   world opens none; the isolated world opens it when the bootstrap's `dev:reload` subscription arrives
   (`src/bridge/client/invoke.ts:155-163,171-175`, `src/bridge/client/install.ts:172-180`,
   `src/platform/darwin/content-world-isolated-source.ts:66-82`). One `GET /_crust/events`, async,
   not parser-blocking, started before the first authored body script runs.
10. Crust adds nothing beyond step 9: no module graph, dynamic import or framework script tag in the
    serving path (`src/bridge/server/assets.ts:141-191` whole). Authored references fetch per reference:
    classic scripts and stylesheets block as authored, module scripts defer execution but their static
    imports fetch after the module arrives. Spread in-repo: default template 1 stylesheet + 1 script
    (`templates/default/public/index.html:6,14`), wrap template 9 assets
    (`templates/wrap/public/index.html:6-9,73-77`), budget fixture and bare `PAGE` none
    (`scripts/perf/fixtures/startup-app/public/index.html:1-16`, `scripts/perf/startup-bare-arms.ts:3-4`).
    Fonts fetch only if authored CSS/HTML names them; the bridge serves the types, creates none
    (`src/bridge/server/http.ts:8-30`).

## Round trips, counted

To first authored script: `bridge-static` arm, 2 serial (302, document) + 1 concurrent events stream
at bootstrap, 0 subresources. Budget fixture app, same count, 0 subresources. Shipped app, 2 serial
plus 1 per authored asset reference, events stream concurrent. Each asset re-enters the handler
token-free, embedded table first, else root directory (`src/bridge/server/assets.ts:50-67`,
`src/bridge/server/handler.ts:112-122`). Connection count is not settleable by reading: the first GET
needs one TCP connection; whether redirect, events and asset GETs reuse it is transport behaviour
below `Bun.serve`. Recorded socket medians settle the stakes: fresh socket 0.119 ms, reused 0.045 ms,
ephemeral bind 0.11 ms (`src/bridge/server.ts:2`), so reuse cannot carry a multi-millisecond delta
alone. Observation: bridge access log or capture counting TCP connects per launch, by path.

## Caching and bytecode

Nothing here is HTTP-cacheable today: document `cache-control: no-store`
(`src/bridge/server/http.ts:32-40`), assets `no-store` (`src/bridge/server/handler.ts:116-122`), and
no `ETag`/`Last-Modified`/`max-age` anywhere in the server (`src/bridge/server/http.ts:1-111` whole).
A primed launch re-fetches all of it by header, whatever the stable port preserves for storage origins
(`src/runtime-host.ts:21`). The document could not cross-launch cache-hit under any headers: its URL
carries a fresh random token per launch (step 5), so the key never repeats. Assets have stable URLs on
the stable port; they are the only responses a cache could serve across launches. No page-JS bytecode
path exists in crust code: the only `--bytecode` compiles the backend binary at build time
(`src/packaging/build-compile.ts:20-36`), and the webview configuration is stock apart from the
crust-net prime (`src/platform/darwin/webview-configuration.ts:24-33`). Whether WebKit caches compiled
inline bootstrap in memory within a launch is WebKit-internal; the nonce changes the script attribute,
not the body bytes, which serialise from config plus function sources
(`src/bridge/client/bootstrap.ts:71-74`, `src/bridge/server/csp.ts:67-72`).

## The networking process question

Inline `loadHTMLString:` hands WebKit a finished string in-process
(`scripts/perf/startup-bare.c:163-166`); `loadRequest:` to `http://127.0.0.1` must traverse WebKit's
navigation and networking machinery before any byte exists (`src/platform/darwin/shim/webview.c:56-77`).
Whether that requires the Networking process spawned or attached at this load, where the inline arm
may never spawn it before its first script, this repo cannot settle; the same question is already on
record for the primed `crust-net` handler (`docs/reviews/perf/21-startup-hypotheses.md:160-161`),
which the bare arm does not prime (flag 8 off, `scripts/perf/startup-bare-arms.ts:52`; shipped prime
at `src/platform/darwin/webview-configuration.ts:30-32`). Observation, no cost asserted: stamp
`loadIssued`, then record the `com.apple.WebKit.Networking` start and parent per arm (process snapshots
or unified log). Starting after `loadIssued` only in the URL arm puts the attach on the segment;
present before load issue in both clears it. The bare arm's bootstrap events stream (step 9) may itself attach networking.

## Reductions that keep the contract

Contract: a page loads from the bridge URL `http://127.0.0.1:<port>/` by the platform's own call; no
page-serving custom scheme (`AGENTS.md:187-192`, `site/app/docs/design/page.mdx:116`). Shipped inline
loading and page-serving schemes are both excluded.

- Mint before navigating. Give host-initiated configured windows a bound document token at creation,
  as dev handshakes and page-created windows already get (`src/runtime-host.ts:83-89`,
  `src/bridge/server/window-create-policy.ts:57-59`) through `mintPageToken`
  (`src/bridge/server.ts:127`). First GET presents a non-seed token, document serves directly, step 5
  and its round trip vanish: 2 serial requests become 1. Still safe: tokenless document requests stay
  refused, a document token cannot mint another label, and today's post-redirect URL already carries
  the document token (`src/bridge/server/handler.ts:55-72`, `src/bridge/server/document-tokens.ts:62-65`).
- Cache the bootstrap serialisation, not the response. It re-serialises seven functions per response
  (`src/bridge/client/bootstrap.ts:73`, `src/bridge/server/assets.ts:182-186`); the body is fixed per
  port and label, only the nonce varies. A cached template with per-response nonce stamping keeps
  `no-store` and unique nonces (`src/bridge/server/csp.ts:37-39`) and removes repeated `toString()`
  work from the JS thread that also pumps the run loop.
- Cache built assets, not the document. Embedded assets are an immutable per-process snapshot
  (`src/runtime.ts:103-105`, `src/bridge/server/assets.ts:50-53`) at stable URLs on the stable port;
  long-lived caching there is contract-safe with `no-store` kept for document and root-disk dev
  serving (`src/bridge/server/assets.ts:150-159`). Named risk: stable names across upgrades need
  bundler content hashes, or a stale asset outlives its binary.
- Inline at the app layer. A bundler single-document app removes asset GETs by construction, and the
  bridge already runs authored inline scripts under the per-response nonce
  (`src/bridge/server/csp.ts:57-72`). Trades document parse size against round trips, per app.

## Reading the `webview-to-bridge` number

The segment is the paired median of per-round `totalMs` differences
(`scripts/perf/startup-budget-arms-intermediate.ts:62-94`), ending at driver detection of the title
`PAGE`'s rAF set, polled on the pump loop (`scripts/perf/startup-bare.ts:116-121`,
`scripts/perf/startup-bare.c:188-194`). It prices to first painted frame detection, not first script,
and inherits frame quantisation (`docs/reviews/perf/17-startup-objective.md:102-105`).

Near zero (about 1 ms paired or less): both serial loopback requests, the mint, the rebuild and
bootstrap execution hide under work both arms pay, the web content process start inside the shared
load-to-first-frame span (`docs/reviews/perf/17-startup-objective.md:167-172`). Consistent with
sub-millisecond socket medians (`src/bridge/server.ts:2`) and handler execution near 0.1 ms
(`docs/reviews/perf/21-startup-hypotheses.md:97`). The remainder then lives in `bridge-to-app`.

Several milliseconds: the wire cannot explain it, so it points at one of four mechanisms, each with
its settling observation. (1) JS-thread queueing: the handler needs the driver JS thread, which
`bare_pump` blocks up to 5 ms per poll (`scripts/perf/startup-bare.c:177-186`,
`scripts/perf/startup-bare.ts:116-120`); the inline arm needs no JS thread. Observation: handler
entry/exit stamps against pump windows (`docs/reviews/perf/21-startup-hypotheses.md:106-108`).
(2) Networking attach at URL load: observation in the networking section. (3) Per-response rebuild
plus bare-arm disk read (step 7) that a built app avoids: observation, handler duration by source or
an `indexHtml`-fed bare arm. (4) Bootstrap parse/exec and events connect the inline `PAGE` never runs
(step 9; size at `docs/reviews/perf/21-startup-hypotheses.md:155-157`): observation, the
empty-versus-real bootstrap variants at `docs/reviews/perf/21-startup-hypotheses.md:164-168`.

Negative: consistent with the inline experiments (document earlier inline, frame later; HTTP round trip overlapped web-process warm-up, `docs/reviews/perf/17-startup-objective.md:107-111`), not proof of that mechanism here.

## Contradictions with the phase table and segment naming

- "Transport" is not wire only. The delta also contains serial bridge bind before window creation
  (step 1, inside `totalMs`, `scripts/perf/startup-budget-arms-intermediate.ts:77`), the 302 mint
  (step 5), rebuild plus disk read (step 7), and bootstrap plus events connect (step 9). The test
  claim holds for flags and page bytes (`scripts/perf/startup-budget-intermediate.test.ts:74-81`),
  not for work performed.
- `floor-to-webview` prices no webview: `webview-only` is spec-identical to the `bare-launch` floor
  (`scripts/perf/startup-budget-intermediate.test.ts:84-88`), consistent with
  `docs/reviews/perf/17-startup-objective.md:197-199`. Webview creation is paid inside both arms'
  window segments (`docs/reviews/perf/17-startup-objective.md:164-165`).
- `bridge-to-app` is not pure crust runtime: it absorbs document-start user scripts (step 3), the
  scheme prime, 16 ms app pump cadence against the bare 5 ms poll
  (`docs/reviews/perf/21-startup-hypotheses.md:62-69`), the invoke shim (step 7), and snapshot
  serving against disk read (step 7). A scheme-prime networking attach lands here, not in
  `webview-to-bridge`, because the bare arm never primes.
- The phase table's load-issue send delta (`docs/reviews/perf/17-startup-objective.md:165-167`) is a
  different span on different anchors, already flagged as not directly comparable
  (`docs/reviews/perf/17-startup-objective.md:167-172`). A segment here neither confirms nor refutes it.

## Non-page reads on the startup path

- Favicon: no bridge or driver code references one. If WebKit requests `/favicon.ico` after parse,
  the asset miss with an extension falls through to the token gate refusal, async and post-document
  (`src/bridge/server/handler.ts:112-162`). Whether WebKit asks is log-observable only.
- Range: no `Range` handling in handler or helpers; full 200 body returned regardless (`src/bridge/server/handler.ts:114-122`, `src/bridge/server/assets.ts:190`).
- Preflight: `OPTIONS` exists only for configured dev origins
  (`src/bridge/server/handler.ts:49`, `src/bridge/server/cors.ts:68-83`). Same-origin navigation and
  subresources do not preflight; a dev page's invoke POSTs may, after its first script.
- Health probes before navigation: none (step 2). The bootstrap events stream (step 9) is the only
  non-page request started before the first authored script, and it does not block the parser.
- Invoke/log POSTs run after first script by construction: fixture reports after `ready` and first
  frame (`scripts/perf/fixtures/startup-app/public/index.html:9-15`); isolated world logs only on
  page-emitted console lines (`src/platform/darwin/content-world-isolated-source.ts:156-166`).
