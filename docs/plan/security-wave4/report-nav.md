# Report — nav / surface cluster

Tree `main` at `eef278f`. One tree, no worktree, no commit, no GUI/e2e run.

## 1 — relative `window.create` base (macOS, Windows, Linux sources)

**Changed.** New `src/platform/document-base.ts` is the one rule all three adapters now call:
a base is accepted only when `isBridgeOrigin(url)` passes, or — when no bridge token is recorded
(dev / unit doubles) — when its origin is loopback. A reference that changes origin during
resolution is refused after resolution too. `darwin/window-adapter.ts`, `windows/window-adapter.ts`
and `linux/window-adapter.ts` each delegate `documentBase`/`resolveDocument` to it. The final
origin check runs before any native load, so a foreign base cannot receive the token the
`window.create` plugin appended before this call.

**Tests (fail before the fix).** `src/platform/darwin/window-adapter-origin.test.ts` — with a
recorded bridge token and a tracked `https://foreign.example/` window, relative create throws
`WindowAdapterError` and creates no child; a bridge-owned base still resolves.
`src/platform/windows/window-adapter-origin.test.ts` — same foreign-base case, asserting no
foreign `webview_new:` got a `token=` query. `src/platform/linux/window-adapter.test.ts` — foreign
label `aaa` sorts first; the bridge-owned `zzz` base is chosen and the credential lands only there.

**Not proven here.** Windows WebView2 and Linux WebKitGTK runtime behaviour cannot be exercised on
this macOS host. CI must add a Windows-runner smoke assertion on the URL passed to the created
webview, and a Linux GTK smoke assertion on the URL passed to `shim_webview_load`; the fake-platform
unit tests above prove the source rule on both.

## 28 — listener identity and close invalidation

**Changed.** `NavigationAdapter` gains optional `identity(label?)`, implemented by
`darwinNavigationAdapter` as the webview pointer. `NavigationListeners` keys installs by
`label@instance`, so a window recreated under the same label gets a fresh `web.start`; a new
document in the *same* webview replaces the old page entry instead of accumulating deliveries;
`invalidateNavigation(label)` drops installs (and calls the adapter's stop) from every window-close
path. `src/plugins/navigation-events.test.ts` proves both the fresh-delegate case (identity 41 → 42
causes a second `start`) and close → reinstall.

**Deliberately changed old test.** The runner test at lines 118–136 asserted two deliveries for two
document tokens; that is exactly the duplicate-event mechanism finding 28 rejects. It now asserts
one delivery and that `stop` from the displaced document cannot silence the current one.

## 29 — surfaces torn down from window close

**Changed.** `SurfaceStore.releaseOwner(instance, ports)` in `src/plugins/browser-surfaces.ts`
and `releaseSurfacesFor` in `darwin/browser-surface.ts` release a surface from the close path. Each
browser adapter registers with `src/platform/browser-owner-registry.ts`; each of the three window
adapters calls `releaseBrowserOwner(nativeWindowHandle)` in `close`. `mine()` keeps its liveness
check as defence in depth but is no longer the only teardown.

**Test.** `src/plugins/browser-surfaces-ownership.test.ts`: `releaseOwner(1, ports)` empties the
store and calls `release` with no later browser command; explicit `close` still works.

## 31 — surface owner is an instance, not a label

**Changed.** `Surface.ownerInstance` and `SurfacePorts.instanceOpen?` carry the native window
instance (`NSWindow *` / `HWND` / `GtkWindow *`) alongside the label. All three adapters set it
from `owner()` and check it against live `nativeWindow()` handles in `mine()`. A recreated label
therefore fails `mine()` with `not-found`, releases the orphan, and lets `browser.open` create a
replacement. Fakes written before the field existed keep the label-only check.

**Test.** `src/plugins/browser-surfaces-ownership.test.ts`: `ownerInstance` 1 → 2 makes `mine()`
return `not-found` and release. No existing test is weakened.

## 27 — reload / loadUrl 401 after the page-side token scrub

**Changed.** `src/platform/darwin/navigation-credential.ts` decides reattachment as a pure
function: `navigationCredentialUrl(url, credential)` appends `token` only when the target is
`isBridgeOrigin`; a foreign origin is returned byte-exact. `DarwinPlatform` binds its windows to
that module in the constructor via `platform-bindings.ts`; `documentCredential(label)` reads the
credential from that window's own recorded document URL, never from another label. Darwin
`reload()` now reads the scrubbed current URL and loads the tokenized equivalent through
`crust_nav_load_url`; `loadUrl()` tokenizes only bridge targets. Fallback stays bare `reload` when
there is no token or no bridge origin (a `crust dev` Vite page). A cookie was not used: it would put
one window's token in reach of every same-origin page. The page-visible URL stays clean because the
isolated script scrubs the freshly loaded document at start, as it did the first one.

**Test.** `src/platform/darwin/navigation-credential.test.ts`: bridge target gets
`?token=doc-token`, foreign target and missing-credential cases stay bare; the adapter's native
load path records the exact bytes for a bridge `loadUrl` and a foreign `loadUrl`; the credential is
read from the named window's own document, not a sibling's.

**Only a GUI e2e can prove.** That a real `WKWebView.reload()` after the scrub gets a 200 document
response, that a same-window navigation to another bridge document gets 200, and that
`location.search` in the page world is still token-free. Run `bun run e2e:window` and
`bun run e2e:dogear` in CI; this lane did not run either.

## Behaviour changes

- Relative `window.create` in a built app now refuses when no bridge-owned window exists; before,
  the first tracked `http(s)` window (including a foreign one) was used as the base.
- With no bridge token recorded (`crust dev`, unit doubles), only a loopback base is accepted.
  A dev window on a non-loopback origin no longer becomes the base for a relative child.
- A new document token in one webview replaces the previous listener; two documents in the same
  window no longer both receive navigation events.
- A window recreated under a closed label gets a fresh navigation delegate and a fresh browser
  surface; the closed instance's surfaces no longer answer after recreation.
- Browser surfaces are released on window close, not on the next `browser.*` command.
- `navigation.reload` and bridge-origin `navigation.loadUrl` now issue a native load carrying a
  reattached per-window token; foreign targets and dev pages keep the old bare behaviour.
- Error text when no base is available now names the bridge origin (kept the old `absolute url`
  wording so existing refusal assertions still match).

## Not fixed, needs a decision

- Surface ownership still starts from `ctx.window`, the page-supplied routing hint. Binding it to
  the token-bound authority requires a bridge change: `src/bridge/server/invoke.ts` must expose the
  authority label (and preferably an authority/instance id) on `PluginContext`, and the browser
  plugin's `open` must pass that instead of `ctx.window`. This lane did not touch `src/bridge/**`.
  The instance checks here stop label reuse; they do not stop a page naming another *open* window.
- Native handles can be recycled by the OS. If a stricter identity is required, the bridge/runtime
  should mint a monotonic window generation and expose it through `window()`; the store already
  takes a generic instance string and would accept it unchanged.
- Windows/Linux native reload token reattachment is out of scope here: those platforms do not use
  the content-world token scrub and have no navigation delegate of this shape.

## Gate

- `bun check <touched files>`: `✓ No type errors in 449 files [126.70ms]`
- `bun test <touched files + their tests>`: `Ran 126 tests across 17 files. [398.00ms]` (126 pass, 0 fail)
- `bun run check:lines`: `error: script "check:lines" exited with code 1` — only `src/plugins/shell.ts` at 205 lines, owned by another lane; every file in this cluster is at or under 200.

## Addendum — authority-bound owner (bridge `ctx.owner` now available)

The two deferred items above are closed with the bridge's `ctx.owner`, the label bound to the
presenting credential (`src/bridge/server/event-scope.ts`). `ctx.window` is left untouched as the
page-supplied routing hint.

- **`browser.open`** now passes `ctx.owner ?? ctx.window` into `BrowserOpenInput.owner`. A page with
  `browser:open` that sends `window: "admin"` while its token is bound to `"worker"` places the
  surface in `worker`; the hint no longer chooses a host. Direct host calls with no credential keep
  the old hint fallback. `src/plugins/browser.test.ts` adds the spoof case and the no-credential
  compatibility case, both asserting `fake.opened[0].owner`.
- **Navigation listener owner** — `NavigationListeners.start/stop` take the owner from
  `ctx.owner`. Where an adapter supplies `identity()`, the install key is that webview instance
  alone (`instance:<ptr>`), with no label in it at all. Without an instance the key is
  `owner:<ctx.owner>`, never the page-supplied label. `src/plugins/navigation-events.test.ts` adds a
  test where two credentials both aim `label: "admin"`, each gets its own install, and stopping the
  worker cannot stop the admin listener.
- **Close invalidation** moves to the instance where the platform has one:
  `invalidateNavigationInstance(view)` is called in the darwin window-close path; Windows/Linux keep
  the `invalidateNavigation(label)` fallback because they expose no webview pointer there. Labels are
  now recorded only for that fallback, never used as the live key.
- **Surface ownership** — `Surface.ownerInstance` remains the native window instance and
  `instanceOpen()` is still required by every real adapter. The host-label open check stays as a
  second condition: it keeps the existing lazy-cleanup contract for fakes, and the label it checks
  now comes from `ctx.owner`, not a spoofable hint. The OS handle-recycling item stays deferred; it
  needs a bridge-minted generation, not a plugin change.

### Behaviour changes (addendum)

- A surface host is now the credential-bound window; a page that claims another window in
  `window:` no longer moves a surface there.
- Navigation installs are keyed by webview instance (or authoritative owner), so a spoofed `label`
  cannot stop another document's listener.

### Gate (addendum)

- `bun check <touched files>`: `✓ No type errors in 431 files [251.18ms]`
- `bun test <touched files + their tests>`: `Ran 129 tests across 17 files. [480.00ms]` (129 pass, 0 fail)
- `bun run check:lines`: `PASS  no file exceeds 200 lines under src, scripts, examples, site, templates`
