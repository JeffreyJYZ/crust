# Fix — bridge and credential lifecycle, commit `1b626a0`

Scope: `src/bridge/**`, `src/plugins/window.ts`, and every plugin that takes a `label` —
`navigation*`, `browser*`, `preview*`, `positioner`, `findinpage`, `downloads`. No commit, no push, no
GUI, no app launch. Gate lines are at the end.

## B1 — HIGH — cross-window credential disclosure through `navigation`: **confirmed**

### The chain, traced end to end

1. **A command carries a label.** `navigation.reload`, `navigation.loadUrl`, `navigation.state`,
   `positioner.*` and `findinpage.*` all take `args.label` (`src/plugins/navigation-target.ts:39`,
   `src/plugins/navigation-load.ts:61`). Nothing in those paths compares it to the caller.
2. **The handler forwards it to the adapter unexamined.** `navigation.ts:86-99` resolves the label
   and passes it last; `navigation-load.ts:38` calls `load.call(native, chosen.url, chosen.label)`.
3. **The policy never saw the command.** `src/bridge/server/window-target.ts:33` read
   `if (plugin !== "window" || UNTARGETED.has(command)) return true;` — so `targetAllowed` returned
   `true` before it looked at a label for every plugin except `window`. The runner calls it at
   `invoke.ts:100` and it was a no-op for `navigation.*`.
4. **The token is attached to the target window.** `src/platform/darwin/navigation.ts:178` calls
   `navigationCredentialUrl(url, () => documentCredential(label))`. `documentCredential`
   (`navigation-credential.ts:27-39`) reads the *target label's* recorded URL and returns **its**
   `?token=`. `loadUrl` then loads that URL into the target webview.
5. **A page in window A can aim B at a bridge path.** With `navigation:loadUrl` granted, A sends
   `{ url: "/anything", label: "B" }`. The adapter composes `http://127.0.0.1:<port>/anything?token=<B's token>
   &window=B` and loads it in B.
6. **`navigation.state({label:"B"})` reads it back.** `navigation.ts:140-150` returns
   `webviewText(native.crust_nav_url, view)` — the native `-[WKWebView URL]` absolute string with no
   scrub. The isolating script scrubs `location.search` in the page world
   (`content-world-source.ts:26-32`), but `crust_nav_url` reads WebKit's own URL object, not the DOM.
   So the address comes back carrying B's document token.

That token is B's bearer: `handler.ts:142-149` admits any issued token on `/_crust/invoke`, and
`invoke.ts:68` makes its bound label the authority — so A acts with B's grants — and
`handler.ts:152-154` admits it on `/_crust/events`, so A also reads B's private event stream. Every
step held; I found no break. This is the most serious finding in the batch.

### The fix

`targetAllowed` now covers every command that names a window, from one table:

```ts
const targets =
    plugin === "window"
        ? !UNTARGETED.has(command)
        : FOREIGN_TARGETED.has(`${plugin}.${command}`);
```

`FOREIGN_TARGETED` names `navigation.*` (all seven), the nine `positioner.*` alignment commands and
the four `findinpage.*` commands explicitly. It is an enumeration rather than "has an `args.label`"
because `label` is not always a window — `dock.badge` names a badge, and `browser.*` names a surface
(handled by its own ownership check, B2). A command absent from the table keeps its old behaviour, so
no unrelated plugin is caught by accident. `targetRefusal` now names the plugin, so the error reads
`navigation.reload targets window "admin"…` instead of `window.reload` for a command that is not in
`window`.

**Refusal reachability, stated exactly.** The check returns `true` when `authority` is `undefined`
(a host call, which has no credential and therefore no window) and when the target is the caller's own
label. So a page whose token is bound to a label is covered on every command in the table; an app with
no `security.capabilities` table still allows everything, because `allows` returns `true` for an open
table. A deployment that wants cross-window `navigation` back must grant `window:manage`.

### Tests

`src/bridge/server/window-target-navigation.test.ts` — six tests. Three fail before, pass after:
a worker cannot `reload` / `loadUrl` / `state` another window (403, and the adapter is never reached —
`seen` is empty, which is what proves the command did not act first and refuse after). Three pass both
ways and pin the rule: self-target works, `window:manage` permits a foreign target, and an open
capability table keeps the old behaviour.

Before: `3 pass 3 fail`. After: `11 pass 0 fail` across both window-target files.

## B2 / B5 — `browser` and `preview` ownership: **confirmed, fallback deleted**

**What was wrong.** `browser.open` chose the owner as `ctx.owner ?? ctx.window`
(`src/plugins/browser.ts:126`), so a page that omitted its credential fell back to a hint it controls.
`browser.navigate`/`state`/`setBounds`/`close`/`capture` took `args.label` with no check at all, and
the platform keys surfaces by that same label — so any window could retarget or close another
window's surface. `preview.show` passed `ctx?.window` as the panel owner
(`src/plugins/preview.ts:116`), so the panel floated over whichever window the body named.

**What changed.**

- `browser.open` now passes `{ owner: ctx.owner }` or omits it. The hint is never read. A host call
  has no owner and the platform resolves its own default window, which is the host's decision.
- `src/plugins/browser-ownership.ts` records which window opened each surface label, from `ctx.owner`
  only, and every surface command consults it before touching the adapter. A foreign label answers
  `not-found` — the same code as a surface that never existed — so a page cannot use the refusal to
  learn what other windows have open.
- The discriminator is **the credential, not the owner**: `allowed()` takes `ctx.pageId`. A caller
  that presented no credential is the host (in-process `app.invoke`) and may act on any surface. A
  caller that presented one must match the owner recorded at `open`, *including when its own label is
  absent* — an unlabelled token is not a licence to act on everything. This is the case the naive
  `owner === undefined` test gets wrong, and it has its own test.
- `preview.show` passes `ctx?.owner` as the panel owner.
- `browser-failures.ts` gained a shared `guarded()` so the six-figure `try/catch` is not repeated six
  times in the plugin, and `absent()` takes an optional command name.

**Behaviour an app can see.** A page that names another window's surface, or a `browser.open` that
relied on the hint to place a surface, now gets `not-found` instead of acting. That is the point.
A single-window app, and any app whose page only touches surfaces it opened, is unchanged.

### Tests

`src/plugins/browser-surface-ownership.test.ts` — seven tests. Four fail before, pass after: a foreign
window cannot navigate, read, move or close a surface; the hint is not an owner; an unlabelled
credential does not grant every surface. Three pin the rule: the opener still reaches its own surface,
a host call still reaches it, and a closed-then-reopened label belongs to the new opener.

`src/plugins/browser.test.ts:57` asserted the deleted fallback (`owner` became the hint on a host
call). It now asserts the rule: the hint is not borrowed, so `owner` is `undefined` and the platform
resolves its own window.

`src/plugins/preview-scope.test.ts:37` now passes both a hint and an owner that disagree — the hint
says `elsewhere`, the credential says `side` — and asserts the surface sees `side`. It failed before
the change and passes after.

## B3 — a private event reached the wrong window's stream: **confirmed, two fixes**

**Half 1 — the bridge broadcast an ownerless private payload.** `scopedEmit`
(`event-scope.ts:64`) passed `authority` straight to `emitScoped`, and `Events.emit` reads an
`undefined` label as *no filter* (`events.ts:90`) — the app-wide broadcast. `authority` is `undefined`
for a token whose label was deleted by `forget`, for an unlabelled token, and for a host call. So
`shell-output` and `download:*` with no owner went to every window. `scopedEmit` now **drops** a
private event when the authority is `undefined`. There is no correct recipient for a private payload
with no owner, so the only safe answer is nobody. App-wide events are unaffected: the branch is only
reached for `WINDOW_PRIVATE_EVENTS`.

**Half 2 — downloads spoke as whichever window called last.** `downloads.ts` cached one
`PluginContext` in `context` (`:50`) and emitted `finished`/`failed` (`:94`, `:101`) and `progress`
(`:118`) from it. A native finish arrives on the single process-wide delegate sink with no request
behind it, so the payload was attributed to whatever command ran most recently. `start` now binds its
own `ctx` to the download id, before the first event, and every later emit for that id goes through
that binding. The binding is dropped when the settled row is pruned, so a page context and its
window's authority are not kept reachable for the process lifetime.

**What I decided.** The rule is: **an unlabelled subscriber receives only events with no label, and a
labelled private event is emitted only by the context that owns it.** An unowned private event is
dropped rather than broadcast. The alternative — broadcasting to unlabelled subscribers — is exactly
the bug.

### Tests

`src/bridge/server/event-scope-private.test.ts` — five tests, all new.
`scopedEmit` drops a private event with no authority and still broadcasts an app-wide one (fails
before the fix). An unlabelled subscriber receives only unlabelled events. A native finish speaks for
the window that started the download even after another window runs a command (fails before), and
progress is reported to the owning window when another window polls it (fails before). The "slot"
case for a labelled subscriber on a live bridge is covered by the existing
`event-scope.test.ts:46`.

## B4 — a stalled body held an admission slot forever: **confirmed**

**Mechanism.** `invoke-request.ts:34` takes the permit before the first byte and releases it in
`finally` (`:105`) — correct for every body that finishes. `readCappedBody` awaited `reader.read()`
with no deadline, and `server.ts:94` sets `idleTimeout: 0` for the SSE stream, so a client that sent
headers and stopped was awaited forever. 32 such requests deny one token, 48 deny the bridge.

**Proven, not asserted.** The shipped old loop against a never-completing `ReadableStream` body is
still pending after 2 s; the new `readCappedBody` returns within its deadline. (Throwaway proof
script, run once, exit 0.)

**The fix.** `readCappedBody` races each `read()` against `BODY_IDLE_TIMEOUT_MS` (10 s) and cancels
the reader on a stall, so the stream is not left attached after the slot is released. The deadline is
per chunk, so a genuinely slow chunked upload is not refused; only a body that has stopped arriving
trips it. The refusal is `bad-request` — a typed failure rather than a hang. The timeout is a
parameter on `invokeRequest`, so a test drives it in milliseconds.

**What I rejected.** Dropping `idleTimeout: 0` — the comment at `server.ts:93` records that Bun's 10 s
default cuts an idle event stream mid-flight, which would break every page holding a stream. Per-chunk
deadlines fix the same problem without that regression.

### Tests

`src/bridge/server/body-idle.test.ts` — four tests. A stalled body is refused with `bad-request`
inside a bounded time; a body that delivers all its chunks inside the window is not refused; a stalled
invoke releases its admission slot (a fresh `acquire` on the same token resolves); the default window
is finite and positive.

## Files

New: `src/bridge/server/window-target-navigation.test.ts`, `body-idle.test.ts`,
`event-scope-private.test.ts`, `src/plugins/browser-ownership.ts`,
`browser-surface-ownership.test.ts`, `downloads-queue.ts`.

Changed: `window-target.ts`, `body.ts`, `invoke-request.ts`, `event-scope.ts`, `browser.ts`,
`browser-failures.ts`, `browser.test.ts`, `downloads.ts`, `preview.ts`, `preview-scope.test.ts`.

Both files I pushed over the 200-line cap were split by responsibility, not trimmed: `browser.ts`
196 lines (refusals moved to `browser-failures.ts`) and `downloads.ts` 190 (queue and emitters moved to
`downloads-queue.ts`).

## Second pass — `consistency.md` §8.5 and §8.1

### 8.5.1 / 8.5.2 (high) — a window that dies without `window.close` kept its token: **confirmed**

**Where the defect was.** `plugins/window.ts:95` called `ctx.revokeDocumentTokens?.(label)` inside the
`close` command handler, and that was the only caller. The title-bar button, a quit and a webview crash
never run that command, so each one left its document token in `labels` (live until the 256-token cap
evicted it) and left its SSE subscriber attached (`events.ts:158` only revokes on that same command
path). A bearer that outlives its window is invoke authority and an event stream.

**The rule I chose.** Revocation hangs on **a label leaving the platform's live window set**, because
that is the one signal every close path produces. `watchWindows` now takes an `onGone` callback, is
mounted whenever a bridge exists (not only when a `window-all-closed` listener is registered), and
calls `bridge.revokeWindow(label)` for each label it saw last tick and not this one. `BridgeTarget`
and `BridgeHandle` both carry `revokeWindow`, so the runtime wires it and a test can drive it.

Two details that decide whether this is safe:

- **The first tick reports nothing.** `previous` is `undefined` until one poll has run, so a watch
  installed after `ready` cannot revoke the tokens it had just minted. There is a test for exactly
  that.
- **Both paths are kept, deliberately.** The command path revokes the instant its own `-close`
  returned; the poll revokes within one interval otherwise. Both run the same idempotent ledger
  mutation — `forgetLabel` on an already-forgotten label returns `[]` — so the second caller is a
  no-op, never a double revoke. Deleting the command path would make a programmatic close wait up to
  250 ms for its own token to die, which is a window in which a page that knows it is closing can
  still invoke.

**What an app can see.** A closed window's token now answers 401 on invoke and its stream is
detached, on every path. Nothing that was working stops working: the window itself is gone.

Tests — `src/app-window-revoke.test.ts`, five tests. Two fail before:
a label that leaves the live set revokes (the token is dead and answers 401) and the windows that
were never closed keep their tokens. Three pin the rule: the first tick revokes nothing, a revoked
token's stream is detached and a second revoke is a no-op, and the bridge target carries the hook.
`src/bridge/server/revoked-document.test.ts` adds the end-to-end pair through a real bridge.

### 8.5.3 (medium) — a reload with a revoked token dead-ended: **confirmed**

**What was wrong.** The document route answered every bad token with the JSON envelope. A reload is a
*top-level navigation*, so the browser rendered that envelope as a blank page with a fragment of text:
no heading, no explanation, and nothing the app's own error handling could see if the app's script
never ran.

**What I decided.** Two different audiences, two different answers, chosen by whether a token was
presented at all:

- **A token was presented and is not issued** — this is a reload (or a stale bookmark) of a document
  whose credential is gone. It gets `expiredDocumentResponse()`: still `401`, still
  `content-type: text/html`, and a page that says the credential was revoked, that reloading cannot
  fix it, and that a new window (`crust window.create`) is what recovers it. The status and code are
  unchanged, so a program's existing 401 handling keeps working.
- **No token at all** — a bare fetch of `/`, which is a program, not a navigation. It keeps the JSON
  envelope.

I did **not** make it re-mint. Re-minting on a revoked token is precisely the escalation the document
route exists to refuse: `handler.ts:63` gates minting on `seeds.has(presented)`, and a revoked token is
not a seed. Auto-minting for any URL that arrived with a dead token would let a page replay an old
document URL and receive a fresh credential for that label.

The client half also changed: a 401 rejection of `ready` now carries `auth: true`
(`CrustInvokeError`), so an app branches on the flag rather than matching a status number.

Tests — `src/bridge/server/revoked-document.test.ts`, three tests. The reload case fails before: it
asserted `text/html` and got `application/json`. The other two pin the boundary: the invoke is still
refused, and a request with no token still gets the JSON envelope.

### 8.1.1 (medium) — a 429 rejected `ready` forever: **confirmed**

**What was wrong.** `handshake.ts` latched `handshaken = true` *before* deciding, so the first
exchange's status was final. The reachable case is a window whose first exchange is refused because
another window already holds the bridge-wide admission ceiling (`concurrency.ts:18`): the bridge
answers 429, the handshake rejected, and since `handshaken` was latched every later `await crust.ready`
threw for the life of the document — and the stream, opened by `connect`, never delivered.

**The fix.** 408, 429 and 503 settle nothing. The latch stays untouched, the caller retries, and the
next exchange decides. Every other 4xx is still a permanent refusal, because a stale token or a bad
origin will not fix itself. A 5xx still counts as reachable, which is the existing rule.

**What I rejected.** Retrying inside the handshake on a timer. The exchange that produced the 429 is
the caller's own invoke, which already rejects with its own typed error; adding a hidden retry loop
would double every refused call and still need a policy for how many times. Leaving `ready` pending is
the same behaviour `status 0` already has, so a caller that wants to wait uses one rule for both.

There is no `Retry-After` on the 429, and I did not add one: `concurrency.ts` refuses after a 40 ms
wait, so the useful number is sub-second and a header would invite a caller to sleep instead of
retrying the exchange it was already making.

Tests — `src/bridge/client/handshake-retry.test.ts`, five tests. The 429 case fails before. The rest
pin that the fix did not soften real refusals: 503 is transient, 401 and 403 stay permanent, and 500
still counts as reachable.

### 8.1.3 (low) — a startup burst sent one subscription message per listener: **confirmed, fixed**

`installInvoke`'s `askWorld` dispatched one `crust:sub` per `attach`, each carrying the whole `asked`
set, and the content world re-walked every name each time — O(n²) messages for a page that attaches 20
listeners at startup. Asks are now batched: `subscribe-batch.ts` collects the names added since the
last flush, schedules one microtask, and sends only those. A synchronous startup pass coalesces into
one message that still lands before any awaited frame; a later `attach` sends only its own name.

The batcher is a separate injected factory, like the other client halves: `installInvoke` is
serialised with `toString()`, so it cannot name module scope. That added one parameter to
`installInvoke` and `installCrust` and one argument to `bootstrapSource`/`pageClientSource`.

Tests — `src/bridge/client/subscribe-batch.test.ts`, three tests, two failing before: a burst of 20
attaches is one message carrying 20 names, and a later attach carries only the name it added. The
third pins that re-attaching an asked name sends nothing.

## Gate, second pass

```
bun check src/bridge src/app-*.ts     ✓ No type errors in 973 files
bun test src/bridge src/bridge/client 178 pass, 0 fail
bun run check:lines                  my files all under 200
```

`check:lines` and `bun check` over the whole tree still report sibling lanes' uncommitted files
(`platform/darwin/preview.ts`, the Windows shims, `plugins/pty.ts`, `plugins/pty-limit.test.ts`), none
of them mine and each modified against `HEAD` by another lane in this shared checkout. Two of my own
files crossed 200 and were split by responsibility: `src/app-watch.ts` → `app-window-poll.ts`, and
`src/bridge/client/invoke.ts` → `subscribe-batch.ts`.

## CHANGELOG

`CHANGELOG.md:13` already describes this batch's target-policy fix and `:15` the private-event and
download-scoping fix, both under `[0.2.33]`. I corrected nothing there and added nothing: the entries
are accurate for what landed, and the `positioner.*`/`findinpage.*` coverage they claim now exists in
`FOREIGN_TARGETED` (my first draft named three `positioner` commands that do not exist — `move`,
`size`, `getSize` — and the real set is the nine alignment commands).
