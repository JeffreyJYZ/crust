# Report — bridge authorisation and lifecycle (findings 14, 15, 16, 27, 32)

Tree: `/Users/jyz/dev/worktrees/crust/merge-main`, base `eef278f`. Owned files: `src/bridge/**` and
`src/plugins/window.ts`. No commit, push, tag, PR, GUI or e2e run. All behavioural tests were
written first: 9 of the original 11 failed on the base tree; all 15 pass after the changes.

## Finding 14 — window-private events are scoped

**Changed.** `Events.emit(event, data, label?)` filters only when a label is supplied; with none it
stays the process-wide broadcast. `Events.stream(port, cors?, label?, token?)` records the label and
token bound at stream open; `handler.ts` passes `state.labels.get(credential)` and the credential.
`createRunner` wraps each request's `ctx.emit`: the window-private names — `shell-output`,
`sidecar-stdout`, `sidecar-exit`, `download:started`, `download:progress`, `download:finished`,
`download:failed` — go through `emitScoped` with the token's authority label; every other event
stays app-wide. `Events.revokeToken(token)` detaches a revoked credential's stream.

**Test.** `src/bridge/server/event-scope.test.ts`: (1) a `worker` token and an `admin` token each
open a stream; a `scope.private` invoke emitting `shell-output` from `worker` reaches only the
worker stream, while a following app-wide `theme:changed` reaches both; (2) unit-level test proving
an unlabelled subscriber receives unscoped frames but not a labelled one.

**Deliberately not changed.** The shell, sidecar and download plugin files belong to another lane,
so the private-event names are listed in `src/bridge/server/event-scope.ts`; if that lane renames a
private event it must update that set. `bridge.emit()` from the host is still unscoped by design.

## Finding 15 — a window command may target only itself by default

**Changed.** `createRunner` applies `targetAllowed` after the existing capability check. For
`plugin === "window"`, an `args.label` different from the token-bound `authority` is refused with
`403 forbidden` unless `capabilities.allows(authority, "window:manage")`. `window.create`, `list`,
`label`, `setCursor` and `setCursorVisible` are excluded: create has its own child-label policy and
the others carry no target label. Putting the policy in the runner covers the state, chrome and
capture groups without editing their modules.

**Test.** `src/bridge/server/window-target.test.ts`: worker with only `window:close` is refused for
`close {label:"admin"}` and `setSize {label:"admin"}` (adapter records no call); the same worker
may close itself; an admin holding `window:manage` may close worker; an app with no capability
table keeps the old cross-window behaviour.

## Authoritative owner on `PluginContext` — the nav lane's gap

**Changed.** `src/bridge/server/event-scope.ts` augments `PluginContext` with a `readonly owner?:
string` field. `createRunner` sets `owner` from `authority`, the label bound to the presenting
token when its document was minted. `window` is untouched: it still carries the page-supplied
routing hint, so existing plugins behave exactly as before. This field is the one plugins should
use for "which window is this really" when they make ownership decisions.

**Test.** `src/bridge/server/owner-context.test.ts`: a `worker` token invokes a plugin with body
hint `window: "admin"`; the result reports `hint: "admin"` but `owner: "worker"`, proving a body
cannot redirect the authoritative label. A second test proves `owner` still comes from the token
when no hint is sent.

**Follow-up owned by the nav lane.** `browser.open`, the surface store and the navigation owner
must switch their ownership checks from `ctx.window`/`BrowserOpenInput.owner` to `ctx.owner`. That
change is not in this lane's file list and was deliberately not made here.

## Finding 16 — document tokens die with the window

**Changed.** `DocumentTokenLedger` gained `forget(token)` and `forgetLabel(label)`; `forgetLabel`
is built on `forget`, and the 256-mint eviction is unchanged as the backstop. `startBridge` puts a
`revokeDocumentTokens` helper on the bridge's `PluginContext`: it forgets every token bound to the
label and calls `events.revokeToken` on each. `window.close` calls it with the target label after
`native.close(label)`. The process seed is not in the issued queue, so it survives.

**Test.** `src/bridge/server/revoke-on-close.test.ts`: a worker token invokes `test:echo`, closes
its own window, then gets `401` on the same token while the process seed still invokes fine; a
second test proves closing `admin` revokes the admin token, not the worker caller's.

**Deliberately not changed.** The ledger has no reverse `tokenFor(label)` API: a label-bound
revocation covers the case where a controller closes another window, which a single caller token
would not.

## Finding 32 — admit invokes before buffering the body

**Changed.** `createRequestLimiter()` bounds in-flight invokes to 32 per presenting token and 48
across the bridge. `invokeRequest` awaits a permit before reading or parsing any body and releases
it in a `finally`. At a ceiling the request queues for `ACQUIRE_WAIT_MS = 40` ms; a slot freed in
that window is granted FIFO (skipping tokens still at their own ceiling), otherwise the request
answers `429 too-many-requests` naming both limits and the wait. The error code and status differ
from a capability refusal (`forbidden`/403). The capability gate remains after parsing, because the
command name is in the body. Origin and token checks stay ahead of acquisition in `handler.ts`.

**Measurement behind the ceilings.** `bun /Users/jyz/dev/rdm/crust-admission-measure/measure.ts`
builds a JSON body of 2,099,205 bytes (2,046 one-KiB strings), reads `process.memoryUsage().rss`
before, after one parse and after allocating plus parsing 100 such bodies concurrently with
`Promise.all`. Measured: one body adds 6.3 MiB RSS and parses in 1.27 ms; 100 add 484.7 MiB
(~4.85 MiB each) and parse in 101 ms. A 48-invoke bridge-wide ceiling therefore bounds the
worst case to ~233 MiB, roughly half of the 100-body run; 32 per token covers an ordinary
8-read or 20-thumbnail burst with headroom.

**Test.** `src/bridge/server/concurrency.test.ts`: eight concurrent ordinary invokes and a
20-invoke thumbnail burst all return 200; a token holding 32 requests makes an over-ceiling
request wait a measured 20–1000 ms before a `429` that names `per-token limit 32` and
`bridge-wide limit 48`, and the handler count proves it never ran; a unit-level limiter test with
custom ceilings (4 per token, 6 total, 30 ms wait) proves a 429 caused solely by the global cap,
that its wait is bounded, and that a queued request receives a slot when one is released.

## Finding 27 — reload after token scrub (deferred)

**Chosen mechanism: native reattachment.** Native keeps the current document token for each
webview/window instance in memory and, when `navigation.reload()` or a `navigation.loadUrl()` for a
bridge URL arrives without `?token=`, re-appends the stored token before `loadRequest:`. This
leaves the token in native process memory only: no cookie, no disk write, and no page-visible
state; history keeps the scrubbed tokenless URL.

**Why not implemented here.** The hooks are `src/platform/darwin/**` (webview store and native
navigation) plus `src/plugins/navigation.ts` / `navigation-load.ts`; all are outside this lane's
file list. The brief forbids reaching across, so this is a requirement for the owning lane, not a
partial bridge change. **Rejected alternative:** an HttpOnly cookie set by the document route is
shared by every window in the WKWebView cookie jar; a page could navigate with another `?window=`
label and inherit that window's token, and the cookie would persist on disk.

**Test required from the owning lane:** load a bridge document, let the content world scrub the
URL, call `navigation.reload()` and a `loadUrl()` to another bridge document, assert `200` both
times and that the bridge client still invokes. No GUI or e2e was run here.

## Behaviour changes

- A window command naming another label now needs a `window:manage` grant when
  `security.capabilities` is configured; `window.close {label:"admin"}` from a worker holding only
  `window:close` changed from success to `403 forbidden`. Apps with no capability table are unchanged.
- Private SSE events listed above now reach only streams opened by a token bound to the same label;
  the same frames from `bridge.emit()` remain app-wide.
- Plugins now see `ctx.owner`, the credential-bound label, alongside the unchanged page-supplied
  `ctx.window` hint. Ownership decisions that read `window` must move to `owner`; the nav lane owns
  that switch for `browser.open`, the surface store and the navigation owner.
- Closing a window now revokes its document tokens immediately: a copied token gets `401` instead of
  staying valid until the 256-mint eviction or bridge stop.
- Invoke now waits up to 40 ms for a slot, then answers `429 too-many-requests` above 32 in flight
  per token or 48 across the bridge, before the body is buffered. A burst of 8 or 20 ordinary
  invokes is unaffected; the refusal names the limits and is not a `forbidden` capability answer.
  No config key was added and no grant was widened.

## Not fixed, needs a decision

- Finding 27, as described above: native reattachment is chosen but needs the platform/navigation
  lane's files.

## Gate

Last line of each gate command on the final tree:

```
✓ No type errors in 128 files [232.57ms]
Ran 237 tests across 42 files. [1.92s]
check:lines  PASS  no file exceeds 200 lines under src, scripts, examples, site, templates
```
