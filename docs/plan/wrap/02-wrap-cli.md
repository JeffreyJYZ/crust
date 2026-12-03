# `crust wrap <url>` — the CLI

## What it writes

```
crust wrap https://news.ycombinator.com --name hn --icon ./hn.png
```

One page read, then one template copy through the same machinery `crust init` uses
(`src/cli/scaffold.ts`: `templateAssets` → `writeTemplate` → `nameTokens`). There is no second
scaffold path; `init.ts` and `wrap.ts` differ only in how they choose a template and a name.

The app directory holds:

| file | why |
| --- | --- |
| `crust.config.ts` | `browser.origins` is `["<scheme>://<host>[:port]"]` and nothing else; `security.capabilities` is **derived from the page**, granted to `main` |
| `public/index.html` | the chrome: `#chrome` (with the tab strip) above the surface region |
| `public/app.js` | the bridge caller: `browser.open` / `update` / `state` / `navigate` / `close`, `window.setTitle`, `opener.openUrl` |
| `public/chrome.js`, `public/tabs.js` | the strip lane's: geometry and tab model, no bridge calls |
| `public/style.css` | the chrome's layout; the surface region is the rest |
| `main.ts` | `ready` / `window-all-closed` only — no app command, the page talks to plugins |
| `package.json`, `.gitignore` | the usual scaffold pair |
| `icon.png` | only when an icon was found **and** is at least 1024x1024 |

`--name` is the directory and the bundle name. `--icon` overrides the page's own icon.

**Ownership in this tree:** `src/cli/**` and the non-page template files (`crust.config.ts`,
`main.ts`, `package.json`, `gitignore`) are this lane's. `templates/wrap/public/*` belongs to the
tab strip lane, which rewrote those files under this lane mid-task (`app.js` → `chrome.js` +
`tabs.js`). Nothing here asserts what the page contains, only that whatever it calls is granted.

## The capability list is derived, not written

The first version hand-listed `browser:open`, `navigate`, `state`, `close`, `update` — and the page
called `browser.setBounds`, which was not granted. It built, it type-checked, and it refused at
runtime, because declaring `security` turns the bridge deny-by-default and a grant is checked per
command, not per plugin.

So `src/cli/wrap-actions.ts` reads every `window.crust.invoke("<plugin>", "<command>"` **and** every
bare `call("<plugin>", "<command>"` in `templates/wrap/public/*.js`, and the config's action list is
exactly that set — no more, no less. `renderCapabilities` groups by plugin (a capability is named by
the plugin it covers) and `grantNames` names the same set, so the two halves cannot disagree.

`wrap-actions.test.ts` is the thing that keeps them in step: it derives the set from the page,
renders the config, runs the real `validateConfig` and `compileCapabilities`, and asserts every call
is allowed to `main` — plus that the granted set equals the called set. Verified by mutation:
deleting `browser:update` from the grant reddens both derivation tests. A page rewrite that adds a
call the config does not grant will fail there, which is the point.

An event subscription is **not** an action: `crust.listen("browser:popup", …)` is the SSE stream,
authenticated by the document token, and `bridge/server/events.ts` has no capability check. A test
asserts no derived action contains `popup`, and that the page really does subscribe, so it cannot
pass vacuously.

The page files must keep the two tokens the CLI substitutes: `{{url_text}}` (the wrapped URL,
JSON-escaped) and `{{name_html}}`.

## The final derived list

Read from `templates/wrap/public/*.js` as the strip lane left them. Each row names the file and line
that proves the call:

| action | proof |
| --- | --- |
| `browser:open` | `public/app.js:42` |
| `browser:update` | `public/app.js:55,65,66,79,132` |
| `browser:close` | `public/app.js:75` |
| `browser:state` | `public/app.js:93` |
| `window:setTitle` | `public/app.js:103` |
| `browser:navigate` | `public/app.js:115` |
| `opener:openUrl` | `public/app.js:158` |

`public/app.js:22-24` is the helper's own `window.crust.invoke(plugin, command, args)` — variables,
so it names no action and is skipped; the literal call sites above are what the grant covers.
`public/app.js:165` is the `browser:popup` subscription and is deliberately absent.

## The three config facts

1. **`browser.origins` carries no path.** `src/config/validate-features.ts:33` compares an origin
   against a load's origin, so `https://x.com/news` authorises nothing while reading as though it
   did — and the validator refuses it. `parseWrappedUrl` returns `url` (path kept, what the page
   opens) and `origin` (scheme, host, port — what the config takes) separately, so the two can
   never be confused.
2. **The capability action is `<plugin>:<command>`.** The generated table names `browser:open`,
   `browser:navigate`, `browser:state`, `browser:close` and `browser:update`, plus
   `window:setTitle`, and grants both capabilities to `main`. `browser:update` is included now
   because the tab strip calls it: a missing action is a deny-by-default refusal at runtime that
   nothing catches at build time.
3. **`browser` is a top-level section**, not under `app`.

## URL and name rules

- `http:` and `https:` only. The refusal names both, and says why (an embedded surface loads
  http(s) and nothing else).
- **A bare host is accepted and read as `https://`** — the one convenience, documented in
  `crust wrap --help` and here. `example.com:8080` is a bare host too, because a scheme needs a
  letter first; `new URL` would otherwise read `example.com:` as the scheme.
- Credentials are refused: `origin` would discard them, so the config would authorise a load it
  never mentions.
- `--name` is **refused, never sanitised**, when it contains `/`, `\`, is `.`/`..`, or holds a
  control character. Silently rewriting `a/b` to `a-b` writes a directory the user did not ask for.

## The page read

`src/cli/wrap-page.ts`, one `fetch` with `AbortSignal.timeout(4s)` and a 256 KiB cap on the bytes
actually read (not the `content-length` header, which is a claim). The icon is capped at 2 MiB.

A failed read is **never a failed scaffold**: the host becomes the name, no icon is written, and the
reason prints as a `note` line. `iconOf` skips a `data:` href (already inline, not fetchable) and
falls back to `/favicon.ico` at the page's origin.

An icon is written only when `pngDimensions` reads at least 1024x1024, because `pngToIcns` refuses a
smaller source — writing `app.icon` for a 32px favicon would be the hand edit this command exists to
avoid. The skip says so and names `--icon`.

## What it verifies

- `bun test src/cli` — 284 pass. `wrap.test.ts` (URL, name, template, a scaffolded config through
  the real `validateConfig`) and `wrap-page.test.ts` (title, `shortcut icon`, `data:` skip,
  `/favicon.ico` fallback, 503, unreachable host, PNG size).
- **Scaffolded and built for real**, not asserted: into a temp dir, `bun install`, then
  `bun run build` produced `dist/hn.app` (87.29 MiB) with no edit to any file. The build printed
  `assets 3 files from public/`, `assembled … dist/hn.app`, ad-hoc sign.
- Refusals driven through the real entry point: `ftp://` names both schemes, `file:///etc/passwd`
  is refused, credentials are refused, `--name a/b` is refused, `--name` on `init` is refused.
- `bun run check:lines` — every new file is under 200 lines (`wrap.test.ts` was split into
  `wrap-page.test.ts` for exactly this).

Not verified here: the app's runtime behaviour (the surface actually loading the origin) needs a
display and is `e2e:browser`'s job, and `bun run skill:check` / `check:lines` currently fail on the
surface lane's in-flight `browser:update` work in `src/plugins/browser.ts` and
`src/platform/darwin/browser.ts`, which this lane does not own.

## What a tab strip needs from the surface API

The strip has landed, and the surface API it needed is `browser:update` — show, hide and re-place a
surface without rebuilding it, so scroll position, form state and history survive a switch. It is
granted, and derived, so it cannot be forgotten again.

- One tab is one surface at one label. A new tab is a second `browser.open` with its own label.
- Switching is two `browser.update` calls (`visible: false` on the outgoing, `true` on the
  incoming) — no reload, no new surface.
- Geometry is `insets` (the chrome's measured height, zero elsewhere), re-resolved natively on
  resize, so the page never computes a rectangle.
- Per-tab state is `browser.state` per label, so the strip keeps a label→state map rather than a
  new command.
- A closed label is never reused: `browser.close` ends that surface for good.

No further surface API is needed. The one thing the strip must keep: at least one surface, or close
the window itself.