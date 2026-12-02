# Verify — bridge authorisation and lifecycle (findings 14, 15, 16, 32, 33)

Tree: main at `eef278f`. Method: source reading plus existing tests only; no app launch, no GUI, no e2e.

| finding | verdict | severity (mine) | decisive file:line | one-line reason |
| --- | --- | --- | --- | --- |
| 14 | confirmed | Medium | `src/bridge/server/handler.ts:153`, `src/bridge/server/events.ts:99-114` | Every issued token opens one global stream; `emit` fans out to all subscribers with no label filter. |
| 15 | confirmed | Medium | `src/plugins/window.ts:67`, `src/plugins/window.ts:83-118` | Target label comes from args; caller grant gates the command, never the target. |
| 16 | confirmed but overstated | Medium | `src/bridge/server/document-tokens.ts:13-18`, `src/plugins/window.ts:83-92` | No revoke API exists and close never calls one; token stays valid until the 256-mint cap evicts it. |
| 32 | confirmed | Medium | `src/bridge/server/invoke-request.ts:65-81`, `src/bridge/server/invoke.ts:79-81` | Body is buffered and parsed before the capability gate; no aggregate limiter anywhere in the server. |
| 33 | confirmed but overstated | Medium | `src/runtime-host.ts:84-100`, `src/plugins/child-env.ts:15-18` | Dev file holds every window token and its path survives into children; dev-only and grant-gated. |

## 14 — event stream not scoped to a window label

**What the code does.** `startBridge` constructs one `Events` and one `emit` closure, shared as `ctx.emit` with every plugin (`src/bridge/server.ts:43,46-47`). The event route checks that the presented header/query token is issued (`src/bridge/server/handler.ts:136-150`) and then calls `events.stream(state.port(), cors)` (`src/bridge/server/handler.ts:152-153`) — no label or token is passed. `Events.stream` adds the subscriber to a single process-wide `Set` (`src/bridge/server/events.ts:120-148`); `Events.emit` iterates that set and enqueues the same frame for everyone (`src/bridge/server/events.ts:99-115`). A frame carries only a name and JSON data (`src/bridge/server/events.ts:45-54`), so there is no target metadata to filter on even if a subscriber had a label. Invocation, by contrast, is scoped to the label bound to the credential (`src/bridge/server/invoke.ts:79-81`; `src/bridge/server/capabilities.ts:12-14,100-103`). Plugins emit payloads with no destination: `shell-output` via `ctx.emit` (`src/plugins/shell.ts:91,98-99`, `src/plugins/shell-stream.ts:136`) and `download:finished` with the full entry including its path (`src/plugins/downloads.ts:93,147`).

**What that means.** Any window holding any issued token — including a label with zero grants, which is deny-by-default at `src/bridge/server/capabilities.ts:10-11` — can subscribe and receive events caused by a more privileged window. The precondition is reachable: the stream needs only a valid token (`src/bridge/server/handler.ts:142-153`), not a grant for the emitting command. This is an architectural limitation, not an authentication bypass, and it matters only for apps that emit sensitive per-window data; hence Medium rather than the author's High. Tests prove broadcast and token requirement but no isolation: `src/bridge/server-events.test.ts:24-48,76-82`.

**Smallest correct fix.** Carry the label in the emit call and in the subscriber record: bind the subscriber's label at stream open from `state.labels.get(credential)`, give `emit` a target label (or an envelope with `window`), and filter in `Events.emit`. If app-wide events are intentional, document that explicitly and forbid sensitive payloads on the bus.

**Test needed.** Yes: two streams opened with tokens bound to different labels, emit from one, assert the other receives nothing. No such test exists.

## 15 — window commands authorised by caller, not constrained by target

**What the code does.** The bridge gate resolves the action from `plugin.command` and checks it against the caller's token-bound authority (`src/bridge/server/invoke.ts:78-81`). It never passes the target label into the gate. `window.ts` then resolves the target from page arguments (`const label = readLabel(args)` at `src/plugins/window.ts:67`) and only verifies the adapter knows that label (`knownWindow`, lines 69-70) before calling `native.close`/`native.focus`/`native.setTitle` (lines 83-118). The same shape applies to the state commands (`src/plugins/window-state.ts:25-38`), so the issue is broader than the three named commands. A target policy exists only for `window.create` (`src/bridge/server/window-create-policy.ts:63-72`), which compares the caller's grants with the child label; no equivalent exists for mutations of an existing window.

**What that means.** A window granted `window:close` can close, focus, rename or resize any tracked label, including one whose capabilities are strictly greater. Per-window grants therefore do not imply per-window ownership. Controller windows may be the intended use, but the distinction is not encoded or documented. Medium: it requires an app to grant the action to a window it does not want to trust with other windows. `src/plugins/window.test.ts:25-44` checks only that a label reaches the adapter; no test checks target authority.

**Smallest correct fix.** Pass the request's bound authority into these handlers and apply a target policy: allow self by default, require an explicit allowed-target list for other labels. Apply it uniformly to `close`, `focus`, `setTitle`, the state group, chrome group and capture.

**Test needed.** Yes: drive two labels through a real bridge, grant the worker `window:close` only, and assert that closing the admin label is refused. No such test exists.

## 16 — window close does not revoke the document token

**What the code does.** The ledger interface exposes only `remember()` and `count()` (`src/bridge/server/document-tokens.ts:13-18`). The only deletion is oldest-first eviction after 256 mints (`src/bridge/server/document-tokens.ts:26-32`). The window close handler calls `native.close(label)` and logs; it touches no token state (`src/plugins/window.ts:83-92`). A repo-wide search finds no other `labels.delete` call. The bridge continues to accept any issued token for invoke (`src/bridge/server/handler.ts:142-150,164-169`), the event stream (`src/bridge/server/handler.ts:152-153`) and page logging (`src/bridge/server/handler.ts:156-161`). The test file itself describes the old behaviour as a copied credential staying valid forever and fixes only the unbounded *count* (`src/bridge/server/token-revocation.test.ts:1-5,20-39`).

**What that means.** A token copied before close remains a valid bearer until 256 later mints or a bridge stop. The page-copy precondition is platform-dependent: a bridge-served URL carries `?token=` (`src/app-windows.ts:29-44`), and only the macOS content world scrubs it and keeps it away from page script (`src/platform/darwin/content-world-source.ts:23-32,137-143`). On Windows and Linux, where no scrub exists, page script can read the URL token; on macOS it cannot. That is why the mechanism is confirmed but the High severity is overstated: the retained token carries only its original window's grants, never escalated authority. Medium.

**Smallest correct fix.** Add `revoke(token)` to `DocumentTokenLedger` (delete from `labels` and from the issued queue) and call it from the native webview/window destruction path for the token bound to that label; also detach SSE subscribers bound to that token.

**Test needed.** Yes: mint a token, prove it invokes, simulate the close/destroy event, assert a 401 afterwards. `src/bridge/server/token-revocation.test.ts` tests only cap eviction, not close.

## 32 — no aggregate request-concurrency limit

**What the code does.** The handler runs origin and token gates before reading a body (`src/bridge/server/handler.ts:128-150`). `Bun.serve` is configured with only `hostname`, `port`, `idleTimeout` and `fetch` (`src/bridge/server.ts:81-87`). The invoke path checks a claimed `content-length` (`src/bridge/server/invoke-request.ts:29-32`), buffers the complete body through `readCappedBody` up to 2 MiB (`src/bridge/server/invoke-request.ts:46,65`; `src/bridge/server/body.ts:12-40`), decodes and `JSON.parse`s it (`src/bridge/server/invoke-request.ts:65-77`), and only then calls `run` (lines 81-89), where the capability gate lives (`src/bridge/server/invoke.ts:79-81`). No per-token or global semaphore exists in `src/bridge` or the runtime files (searches for in-flight, semaphore, concurrency and rate-limit terms returned no matches).

**What that means.** A holder of any issued token can open many simultaneous maximum-size requests for commands it is not granted; every one allocates and parses up to 2 MiB before returning 403. The per-request cap and the early token gate keep this from being an anonymous or unbounded-per-request issue, so Medium.

**Smallest correct fix.** Acquire a permit keyed by the presenting token plus a global permit before `readCappedBody` in both the JSON and binary branches, release it in `finally`, and answer 429 when exhausted. Keep the origin/token checks ahead of acquisition.

**Test needed.** Yes: hold one request open and assert request N+1 gets 429 rather than a parsed 403. `src/bridge/server-events.test.ts:125-162` tests 1 MB bodies only, not concurrency.

## 33 — dev handshake survives environment scrubbing

**What the code does.** Handshake publication happens only when `dev.url` is set (`src/runtime.ts:137-146`). It mints one non-seeding document token per configured window label, writes `{ url, token, tokens }` to a 0600 file, and sets `process.env.CRUST_DEV_FILE` to its path (`src/runtime-host.ts:74-103`). `childEnv` copies the whole environment and deletes only `CRUST_BRIDGE_TOKEN` (`src/plugins/child-env.ts:15-18`); both spawn sites use it (`src/plugins/shell.ts:76-83`, `src/plugins/sidecar-control.ts:71`). Child stdout/stderr are returned to the page by `shell.output` (`src/plugins/shell.ts:114-128`) and streamed as events by the shell and sidecar plugins (`src/plugins/shell.ts:98-99`, `src/plugins/sidecar-control.ts:85-88`). A child that prints the file therefore hands the page both the path and every label's token. Those tokens are accepted as credentials by the bridge (`src/bridge/server/handler.ts:142-150`) even though they cannot mint further documents (`src/bridge/server.ts:52-65`; `src/bridge/server/handler.ts:63`).

**What that means.** With a dev run plus an explicit `shell:spawn`/sidecar grant and an allowlisted file-reading program (`src/plugins/shell-resolve.ts:26,66-76`) or a declared sidecar, a page can cross per-window capability boundaries in development. The 0600 mode does not help against a child of the same user. The author's High is overstated because the route is dev-only and gated by grants that deny by default: Medium.

**Smallest correct fix.** Delete `CRUST_DEV_FILE` (and any other dev-only variables) in `childEnv`; preferably give children an explicit minimal environment rather than a copy. Stronger: stop storing all window tokens in one file readable by page-controlled children.

**Test needed.** Yes: extend `src/plugins/child-env.test.ts:28-40` to assert `CRUST_DEV_FILE` is absent from the returned env and from a real `printenv` child; none exists today. `src/bridge/dev-label-token.test.ts:48-84` verifies per-label tokens and file cleanup, not child scrubbing.
