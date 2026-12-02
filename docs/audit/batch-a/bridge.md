# Audit — bridge and credential lifecycle, commit `1b626a0`

Scope: `src/bridge/**`, `src/plugins/window.ts`, reload/reattach. Attacks run listed per finding;
areas that held are named at the end with why the attack failed.

## B1 — HIGH — cross-window credential disclosure through `navigation`

`src/bridge/server/window-target.ts:33` — `if (plugin !== "window" || UNTARGETED.has(command)) return true;`

The new target policy covers only `plugin === "window"`. `navigation.reload` and
`navigation.loadUrl` take an arbitrary `label` (`src/plugins/navigation.ts:129`, `:147` →
`src/plugins/navigation-load.ts:38`) with no `window:manage` check. On darwin the adapter reattaches
the *target* window's credential to the caller-chosen URL (`src/platform/darwin/navigation.ts:178`),
and `navigation.state` returns the unscrubbed native URL. So a page in window A holding
`navigation:state` and `navigation:loadUrl` can aim window B at a bridge-origin path of A's choosing,
then read B's document token from `navigation.state({label:"B"}).url`. That token is B's bearer:
invoke authority plus B's event stream via `?token=`.

Smallest fix: extend `targetAllowed` beyond `plugin === "window"` (a per-command target table, or
`args.label` for every plugin that acts on a window) and refuse `navigation.*` on a foreign label
without `window:manage`.

## B2 — MEDIUM — `browser` and `preview` stay cross-label

`src/plugins/browser.ts:135` (`navigate`), `:154` (`setBounds`), `:163` (`close`) and
`src/plugins/preview-surface.ts:101` all act on a body-supplied `label`. Same root cause as B1: the
one-module policy never sees these plugins. A page can retarget or close another window's browser
surface, and `preview.show` floats over a window the caller does not own.

Smallest fix: the same table as B1.

## B3 — MEDIUM — a scoped private event reaches the wrong window's stream

`src/bridge/server/events.ts:90` — `if (label !== undefined && subscriber.label !== label) continue;`

A subscriber's label is captured when its stream opens from `state.labels.get(credential)`
(`handler.ts:154`). Two windows served by the same credential, or a stream opened before a
re-mint, share a label; and `scopedEmit` keys on `authority` which is `undefined` for any token
whose label entry was deleted by `forget` without re-mint. `undefined` skips the filter entirely, so
`shell-output` and `download:*` payloads broadcast app-wide. `downloads.ts:94` additionally emits
from the plugin's *last* stored `context` (`downloads.ts:50`), so a native finish is attributed to
whichever window called last, not the window that started the download.

Smallest fix: bind the download entry to the `pageId` that started it and emit with that owner;
treat `authority === undefined` on a private event as a refusal to emit rather than a broadcast.

## B4 — LOW — an admission slot survives a body the runtime never releases

`src/bridge/server/invoke-request.ts:30` takes the permit, `:130` releases it in `finally`. The
release is correct for every path that returns. But `readCappedBody` (`body.ts:22`) awaits
`reader.read()` with no timeout; a client that sends headers and then stalls holds the permit until
Bun's `idleTimeout: 0` (`server.ts:94`) — meaning forever. 32 such requests per token deny service to
that window, 48 deny the bridge. Aborted bodies are fine (`reader.cancel()` runs).

Smallest fix: race the body read against a deadline, or drop `idleTimeout: 0` for non-SSE routes.

## B5 — LOW — `ctx.owner` does not fall back, but `preview` does

Checked the specific question: `ctx.owner` is `authority` only (`invoke.ts:108`) and never the hint —
that holds. But `src/plugins/preview-surface.ts:101` uses `request.window` (the hint) to pick the
owner window, and `browser.ts:126` deliberately falls back to `ctx.window` when `ctx.owner` is
missing. On a direct host call there is no authority, so the hint is the only identity — acceptable —
but it means B2's cross-label reach is not the only path: a page that omits its hint also lands in
the fallback.

Smallest fix: none needed for `owner`; note the fallback as intended for host calls only, and gate
the page path on `ctx.owner !== undefined`.

## Areas that held

- **Minting for a label the caller does not hold.** Tried `?window=admin` on a bound token, a
  document fetch with a foreign `?token=`, and binary-form `?window=`. `handler.ts:63` gates minting
  on `seeds.has(presented) && origin === null`, and only the process token is a seed
  (`handler.ts:33`), so a document token re-serves and never mints. Held.
- **`ctx.owner` falling back to the hint.** `invoke.ts:108` sets `owner: authority` unconditionally.
  Held; see B5 for the plugins that read the hint instead.
- **A revoked token for invoke.** `forget`/`forgetLabel` delete from `labels`, and `handler.ts:142`
  admits only `labels.has(value)`, so a revoked token is refused on invoke and on the event stream.
  Held.
- **Reload reattachment to a foreign origin.** `navigation-credential.ts:49` returns a foreign URL
  byte-exact and only sets `token` when `isBridgeOrigin`. `window-create.ts:104` refuses a
  `//host` path on the bridge origin. Held — the leak in B1 is *which window's* token, not *which
  origin*.
- **Second connection for the same label.** Multiple streams per label are allowed by design; each
  carries its own credential and is revoked individually (`events.ts:158`). Held, except the
  shared-label case in B3.
