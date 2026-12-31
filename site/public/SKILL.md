---
name: crust
description: You MUST use this when developing with crust, building, running, packaging or debugging a crust desktop app (Bun backend plus the system WebView, no Rust and no bundled Chromium). Covers crust init, crust.config.ts, main.ts commands, the window.crust page API, capability grants, window.capture and the testing namespace, and signed releases. Not for Tauri, Electron, or a plain web app with no native window.
---

# Building with crust

crust makes a desktop app out of Bun and the system WebView. No Rust, no bundled Chromium, no
native build step: the backend is TypeScript Bun runs, the frontend is a page the bridge serves,
and they talk over a loopback bridge with a bearer token. macOS 13+, Linux (GTK3 + WebKitGTK),
Windows (WebView2), x64 and arm64.

This file is the working surface: everything here is enough to build, run and verify an app. It is
not the full reference, when a table stops, the command reference is at
<https://crust.jyz.land/docs/reference/api>, one page per area and indexed by namespace. The docs
index is <https://crust.jyz.land/>.

Where a released app or crust package carries the prebuilt native library, launch loads it
instead of compiling: it is built once at build time, signed with the app, and named for the
machine's architecture. The one library carries the main shim and every C unit the launch path
loads (menu, status bar, find, navigation, media capture, network, deep link, crash), so nine
`cc()` sites share one `dlopen`. A source install with no artefact, `bunx` or a bare checkout,
still compiles each unit with TinyCC on first use; that fallback is why developing needs no SDK
and no per-arch build step. App code is unchanged either way: the library exports the same
symbols the FFI declarations already name.

A `crust build` that would bundle a `dist/native` shim older than the shim C sources refuses with
`StaleNativeError`, naming the artefact, the newer source and the fix, `bun run build:native`. A
warning would scroll past and let a live test measure the old library, so the refusal is hard. The
versioned `~/.cache/crust/native/<tag>` entry is never refused. Set `CRUST_ALLOW_STALE_NATIVE=1` to downgrade the refusal to one warning line and proceed. `XDG_CACHE_HOME` rebases the compiled CLI's private `crust/framework/<version>` cache (default `~/.cache`; a tampered tree is refused by name).
`CRUST_SHIM_AUDIT=1` adds ownership counters to the macOS shim compiled from source in `crust dev` or an e2e harness; no-op in production, in a compiled binary, or when the shim sources are absent.

## Quickstart

```sh
bunx github:JeffreyJYZ/crust#v0.2.66 init my-app   # plain HTML, no bundler
bunx github:JeffreyJYZ/crust#v0.2.66 init my-app --react   # also --next, --svelte, --vue, --solid
cd my-app && bun install
bun run dev        # crust dev
```

`brew install JeffreyJYZ/tap/crust` gives the same CLI on macOS, and `bun add -g github:JeffreyJYZ/crust#v0.2.66` installs that tag globally as `~/.bun/bin/crust` on any platform (`bun add -g crust` is a different, unrelated npm package, always name the `github:` specifier). Release binaries for all six platform/arch pairs are on the releases page; a bun global sits earlier on `PATH` than Homebrew's prefix, so where both exist the bun copy answers `crust`.

## What a scaffold is

| file | role |
| --- | --- |
| `crust.config.ts` | app identity, windows, security. The only required file. |
| `main.ts` | the backend: `app.command(...)`, `app.on(...)`, then `await app.run()` inside an async `main()` |
| `public/` | what the window loads. `index.html` required. Served by the bridge itself. |

`--react` / `--svelte` / `--vue` / `--solid` / `--next` replace `public/` with a Vite or Next frontend
and add `dev.url`, so `crust dev` runs your dev server and points the window at it. `--solid` is Vite
plus Solid 2, not SolidStart: Solid 2 retired it, and `dev.url` wants one SPA on one origin.

## `crust.config.ts`

```ts
import type { CrustConfig } from "crust";

export default {
  app: {
    id: "land.jyz.myapp",
    name: "My app",
    version: "0.1.0",
  },
  windows: [
    {
      label: "main",
      url: "/",
      width: 900,
      height: 640,
      title: "My app",
    },
  ],
  security: {
    capabilities: [
      {
        name: "app",
        actions: ["app:greet"],
      },
    ],
    grants: {
      main: ["app"],
    },
  },
} satisfies CrustConfig;
```

### `app`

| key | default | notes |
| --- | --- | --- |
| `id` | required | reverse-DNS. Seeds the bridge port and is the notification identity |
| `name` | required | also the bundle name: `name.app` |
| `version` | required | `CFBundleShortVersionString` |
| `icon` | unset | **PNG**, resolved from the project dir. macOS converts to `.icns`; other platforms carry the PNG |
| `activate` | `"first"` | `"first"` / `"always"` / `"never"`, when a window create brings the app forward |

### `windows[]`

`label` (required, the handle every `window` command uses), `url` (default `/`), `width` 1100,
`height` 760, `minWidth`, `minHeight`, `title`, `material` (`"none"`; vibrancy/mica/acrylic/tabbed).

### `testing`

`activation`, the test-run key: `"on-demand"` (default outside `crust test`: launches without
activating and raises the app once for the first accessibility read that needs it), `"never"` (never
activates, and `accessibility.elementCount` answers `needs-activation`), `"inherit"` (follows
`app.activate`), or `"always"` (raises on every window create); `"none"` and `"auto"` alias `"never"`
and `"inherit"`. Production ignores the key and `app.activate` decides. Under `crust test` the env
layer supplies `"never"`, so neither this key nor `space` needs hand-writing: `"inherit"` and
`"on-demand"` resolve to `"never"`, only an explicit `"always"` opts into focus (and crust hands focus
back), and an explicit `testing.space` wins over the run's default. Page-level `testing.*` and
`window.capture` work in every mode, so a probe sees and drives a page without stealing focus.

`space`, `"own"` only, absent by default outside a test run (`crust test` supplies `"own"` on macOS).
`"own"` places every window this app opens on a Space the human is not looking at, chosen by rule from
the window's own display (first non-current Space holding no windows, else the lowest non-current
one). macOS only, over private SkyLight calls; it never switches the human's Space. Linux and Windows
refuse the launch naming the platform. A non-current `WKWebView` still paints and captures, so no
`prime` and no occlusion hold are needed.

### `dev`

`url`, one dev-server origin every window loads verbatim; `windows[].url` is then ignored and that
origin becomes the one extra origin the bridge allows. `beforeDevCommand`, started, not awaited.
`CRUST_DEV_FILE` names the bridge handshake path `crust/vite` reads (default `devHandshakePath()`
in the OS temp dir). Vite needs `strictPort: true`, or a moved port makes every invoke `bad-origin`.

### `build`

`assets` (`"public"`), the directory embedded, must hold `index.html`; `beforeBuildCommand`, run to
completion, a non-zero exit aborts the build; `minimumSystemVersion` (`"13.0"`); `urlScheme`; and
`sidecars`, executables copied beside the binary at `0755` that `sidecar.spawn` may run. A sidecar
path that resolves through a symlink to a file outside the project is refused at validation and build.

`preview.width`/`preview.height` are positive integers in points (either may be omitted; absent uses the panel's own default). `browser.origins` lists `http(s)` origins, scheme, host and port only (unset denies all), an embedded surface may load; `browser.spaFallback` names the entry document relative to the asset directory (usually `"index.html"`) served instead of a refusal to a `text/html` request for a missing client-side route, while missing assets stay `404`.

### `shell`, `sidecar`, `pty`

All three give a spawned child an explicit environment, `PATH HOME TMPDIR TMP TEMP LANG LC_ALL SHELL
USER LOGNAME SSH_AUTH_SOCK USERPROFILE SystemRoot` and nothing else. Add names with `envPassthrough`
on the same section; the bridge token, dev handshake path and crash-guard token are refused by name, so
a tool that needs `GIT_*`, a proxy variable or `JAVA_HOME` must have it listed. `shell` also carries `allow` and
`cwdRoot`.

### `security`, read this one carefully

```ts
security: {
  capabilities: [
    {
      name: "fs",
      actions: ["fs:*"],
    },
    {
      name: "app",
      actions: ["app:greet"],
    },
  ],
  grants: {
    main: ["app", "fs"],
    admin: ["app"],
  },
}
```

- **Absent or empty `capabilities` allows every command.** That is the compatibility guarantee, and
  the runtime logs one `security.capabilities-open` warning at startup so the open default is visible.
- **Present and non-empty denies by default.** A label with no `grants` entry holds nothing, and
  each namespace a page calls needs its own `capabilities` entry with the actions it may use plus
  that capability in the label's `grants`, granting one namespace does not grant another.
- An action is `plugin:command` with `*` as the only metacharacter: `fs:*`, `dialog:openPanel`.
- App commands can be narrowed: `app:<name>` (e.g. `app:notes.save`). `app:invoke` is the broad
  alias that grants every app command, present and future, useful while sketching, wrong in a
  shipped app.
- **A grant is per window label, bound to the token when its document was served.** A page
  writing `"window": "admin"` in its own invoke body can address that window but cannot hold its
  grants. A command naming a `window` label that is not the caller's own needs the `window:manage`
  action. `window:*` still covers it; apps with no capability table are unaffected.
- **A runtime `window.create` target must be declared first**, a key in `grants` or a `windows[]`
  entry, and its grants must be a subset of the caller's: an undeclared label answers
  `undeclared-window`, one with broader grants answers `unauthorized-label`, both before any document
  token exists.
- This is authorisation, not a sandbox. A label holding `fs:*` reaches every path `fs` can.

`fs.scope` (absolute prefixes), `shell.allow` (program allowlist), `shell.cwdRoot`, `updater.pubkey`
(base64 of 32 raw bytes) and `updater.endpoint` narrow a plugin's reach. Narrow there, not here.
`updater.autoCheck` says whether the app wants a startup check (`updater.config` reports it); `updater.allowFileUrl` permits a `file:` artifact URL in `updater.download`, for a test, not a shipped app.

`updater.pubkey` is **required** unless the app sets `updater.allowUnsigned: true`: with neither,
`check` and `download` refuse with `requires: "updater.pubkey"`, so every digest-only updater must opt in.

Two keys matter when the app is driven rather than used: `dev.ignore` keeps a written artefact from
restarting the backend and rotating the bridge token, and `singleInstance.id` names the lock so a probe
runs beside the user's copy instead of raising it. `CRUST_SINGLE_INSTANCE=0` disables that check for one launch. Top-level `extensions` (string array, project-relative) loads exactly those files; absent, the loader discovers `extensions/*.ts`, and a relative entry climbing out of the project is refused.

**Reaching an external service needs a CSP entry.** A built app serves `connect-src 'self'`, so a page's
`fetch`, `WebSocket` or `EventSource` to a provider is refused, while the same call works in `crust dev`,
which sets no policy and only warns about the difference. `security.csp` replaces the whole policy
(`connect-src 'self' https://api.example.com wss://api.example.com`); a single-file app declares it as one
`crust-security:` JSON line, `//` in a module or `<!-- -->` in `.html`. Microphone capture needs nothing
beyond `security.microphone`.

## `main.ts`

```ts
import { app } from "crust";

async function main(): Promise<void> {
	app.command("greet", ({ name }) => `hello ${typeof name === "string" ? name : "there"}`);

	app.on("ready", () => console.log("window open"));
	app.on("window-all-closed", () => app.quit());

	await app.run();
}

main().catch((error: unknown) => {
	console.error(error);
	process.exit(1);
});
```

| export | signature |
| --- | --- |
| `app` | the singleton, inert until a platform and config attach |
| `app.command(name, handler)` | `(args) => unknown \| Promise<unknown>`. Throw or return; both reach the page |
| `app.use(plugin)` | register a `PluginDefinition` |
| `app.on(event, listener)` | `ready`, `window-all-closed`, `activate`, `before-quit`, `will-quit`, `reopen`, `error` |
| `app.invoke(name, args)` | call your own command in-process |
| `app.quit()` | end the app |
| `app.run()` | start. `command`/`use` throw after this |
| `createApp(platform, config)`, `loadConfig`, `validateConfig`, `definePlugin` | also exported |

Handlers run on the pump thread, so keep them fast. An async handler is awaited and does not block.

## Built-ins and capabilities

These are the built-in namespaces: each registers before your code runs, as do `app` and
`single-instance`, with four exceptions, so no count in prose can stay true. `updater` registers
only when the config has an `updater` section, and `pty` only when it has a `pty` one (so `pty` is
absent from the list below, which is generated without a config); `testing` only when the process
starts with `CRUST_TEST=1`; and a non-empty `plugins` array narrows the built-ins to exactly the
names it lists (`app` and anything mounted with `app.use` always register). `app.use` is only for
your own plugins, never a built-in, so a page may call `store.get` with no registration step.

`pty` is a real terminal a page drives: `pty: {}` in the config registers it, `{ shell }` picks the
one program it may run (absent is the login shell, and `open`'s `program` is accepted only when it
resolves to that same one), and a window label needs the `pty:open` action, a `shell` grant never
implies it. Commands are `open/write/resize/close/list`; output arrives as `pty-data` events whose
`chunk` is **base64** (decode to bytes, never to text), and `pty-exit` carries the child's own code
and signal. macOS and Linux run it over `Bun.Terminal`; Windows runs it over a ConPTY
pseudo-console, with `pty.shell` (`cmd.exe` by default) as the program.

A namespace still needs its own capability and grant before a page may call it, see `security`
above. For `store.get`:

```ts
security: {
  capabilities: [
    {
      name: "store",
      actions: ["store:*"],
    },
  ],
  grants: {
    main: ["store"],
  },
}
```

Without the `main` grant the same call returns `forbidden`.

## The page side

```js
await window.crust.ready;
const answer = await window.crust.invoke("greet", { name: "Ada" });   // routes to app.invoke
const files  = await window.crust.invoke("fs", "list", { path: "." }); // plugin:command form
```

**App commands are never called through the `app` namespace.** `invoke("greet", args)` is the only
form: the client turns it into `app.invoke { name: "greet", args }`, and the grant resolves as
`app:greet`. `invoke("app", "greet", args)` addresses a namespace named `app` that has no such
command, so it answers `unknown-command`, and a grant of `app:greet` would not authorise it either.

`await window.crust.ready` resolves on the first exchange that proves the bridge answered: an SSE
frame, a 2xx, or an `ok:true` envelope carrying a typed command failure. A 4xx **refusal body**, stale token, bad origin, no route, rejects with a `CrustInvokeError` carrying `code:
"bridge-refused"` and the HTTP `status`; a command's own 4xx does not. A handler throw (5xx) still
proves reachability and resolves `ready`; a status-0 transport failure leaves it pending.

**A 429 also rejects `ready`, permanently, and it is not a refusal of this page.** The admission
limit is at most 32 in-flight invokes per token and 48 bridge-wide; a page whose *first* exchange is
refused because other windows hold all 48 gets `bridge-refused` with `status: 429`, and the client
latches that rejection, later `await window.crust.ready` throws forever and the window receives no events.
Retry the invoke rather than treating it as a bad token or a dead bridge, and expect no
`Retry-After`.
`window.crust.once(event, timeoutMs?)` rejects with `code: "once-timeout"`
after `timeoutMs` (default 30s) and drops its waiter; without the timeout an event with no emitter
stayed pending for the page's whole life.

- `window.crust` is injected by the bridge. **Never import crust in page code**, two clients.
- A refused command rejects with a `code`. A command answering a typed failure
  (`{ ok: false, code }`) resolves with it and the transport carries a 4xx/5xx.
- `window.crust.a11y.pageTree(selector)` returns `{ nodes }`, each
  `{ role, label, focusable, readingOrder }`, the DOM's view, not the OS accessibility tree.
  `focusElement(selector)` answers `{ active: { role, label } }`, what actually took focus.
- In `next dev` there is no `window.crust`, because nothing injects the client into a document the
  Next dev server serves. A built app works.

## Plugin namespaces

<!-- skill:commands:begin -->
- `accessibility`, trusted prompt elementCount announce title focus
- `autostart`, enable disable isEnabled
- `browser`, open navigate back forward state setBounds update close capture
- `clipboard`, read write readImage writeImage
- `crash-reporter`, last list report configure clear install uninstall
- `database`, open close exec query get
- `deep-link`, scheme url
- `dialog`, openPanel savePanel cancel
- `dock`, badge badgeLabel bounce progress
- `downloads`, list start cancel directory setDirectory
- `findinpage`, search next previous clear
- `fs`, readTextFile writeTextFile list remove rename readBinary writeBinary mkdir stat scopeList
  scopeAllow scopeRevoke
- `i18n`, locale setLocale messages translate load
- `keychain`, set get delete list
- `logging`, setLevel level configure write tail
- `menu`, setAppMenu showContext reset read isDefault
- `navigation`, start stop state reload goBack goForward loadUrl
- `network`, status onChange rules setRules log clearLog
- `notification`, requestPermission notify
- `opener`, openPath openUrl revealItem
- `os`, info paths locale
- `positioner`, center topLeft topRight bottomLeft bottomRight topCenter bottomCenter leftCenter
  rightCenter
- `power`, state idleSeconds sleepPrevent sleepAllow onSleep onLock onWake onScreenSleep
  onScreenWake onUnlock
- `preview`, show hide
- `screen`, list primary
- `shell`, spawn output write close kill list
- `shortcut`, register unregister unregisterAll isRegistered list
- `sidecar`, spawn write list kill
- `store`, get set delete keys clear save
- `stronghold`, open close set get delete keys
- `testing`, click clickAt type key hover pointerDown pointerMove pointerUp drag dragEnter dragOver
  dragLeave drop eval query waitFor console scroll clickWindow makeKey hold release
- `theme`, current set reset
- `tray`, setTitle setTooltip setMenu show hide destroy
- `window`, create close focus setTitle list isOpen label setSize getSize setPosition getPosition
  setAlwaysOnTop isAlwaysOnTop setFullscreen isFullscreen minimize unminimize isMinimized maximize
  isMaximized setDecorations isDecorated setOpacity opacity setCursor setCursorVisible capture
- `window-state`, save restore forget saveAll restoreAll forgetAll
<!-- skill:commands:end -->

Each has commands with documented args, answers and failure codes, `fs.readBinary`,
`tray.setTooltip`, `power.onSleep`, `updater.install`. A capability must grant the namespace before a
page may call it (see above). Every command is `invoke("<namespace>", "<command>", { args })`. The
eight a first app reaches for are below, names and arg shapes only; answers and codes live in the
/reference/api pages linked at the top.

| namespace | commands → args |
| --- | --- |
| `store` | `get {key,name?}` · `set {key,value,name?}` · `delete {key,name?}` · `keys`/`clear`/`save {name?}`. `name` picks a separate `store.<name>.json`; omit it for the default store |
| `fs` | `readTextFile {path}` · `writeTextFile {path,contents}` · `list`/`stat`/`readBinary {path}` · `writeBinary {path,bytes}` · `mkdir {path}` · `remove {path,recursive?}` · `rename {from,to}` · `scopeList` · `scopeAllow`/`scopeRevoke {path}` |
| `dialog` | `openPanel {title?,multiple?,directory?,filters?}` · `savePanel {title?,suggestedName?,filters?}` · `cancel`. `{paths: []}` means the user cancelled |
| `window` | `create {label,title?,width?,height?,url?,activate?}` · `list` · `label` · `close`/`focus`/`isOpen`/`minimize`/`unminimize`/`isMinimized`/`maximize`/`isMaximized`/`isDecorated`/`opacity`/`getSize`/`getPosition`/`isAlwaysOnTop`/`isFullscreen {label}` · `setTitle {label,title}` · `setSize {label,width,height}` · `setPosition {label,x,y}` · `setAlwaysOnTop`/`setFullscreen`/`setDecorations`/`setOpacity {label,value}` · `setCursor {cursor}` · `setCursorVisible {value}` |
| `notification` | `notify {title,body?,id?,waitMs?}` · `requestPermission` |
| `clipboard` | `read` · `write {text}` · `readImage` · `writeImage {png}` |
| `shell` | `spawn {program,args?,cwd?,env?,stdin?}` (`stdin: "pipe"` to feed it) · `output`/`close`/`kill {id}` · `write {id,data}` · `list` |
| `tray` | `setTitle`/`setTooltip {text}` · `setMenu {items:[{label,onClick?}]}` · `show`/`hide`/`destroy` |

`database` holds 16 open connections per app, a 17th `open` refuses with `too-many-requests`, and
`query` refuses past 10,000 rows with `too-large`; SQLite steps run on a worker, so a slow query
cannot stall an invoke. A tray label is at most 95 UTF-8 bytes with no embedded NUL on every
platform; a dock badge is 255 bytes, and `pty.open` allows 32 live terminals per app, or 4 on
Windows.

### `keychain` on ad-hoc builds

An ad-hoc signed macOS bundle has no `application-identifier` entitlement, so the OS refuses
`keychain.set` with `handler-error`. A later `get` answering `found: false` then means "nothing was
stored", not "nothing stored yet", check the answer of `set`. There is no framework-level plaintext
fallback: use `stronghold` for a secret an ad-hoc build must keep. Windows and Linux have no such
entitlement. `service`/`account` may not contain a NUL (nor a backslash on Windows); `secret` may be
empty but not NUL-bearing.

### Mounting your own native adapters

`crust/plugin` exports plugin factories but not the platform adapters. To mount a custom native
set (a menu, notifications, keychain, panels), import your platform's subpath:

- macOS: `import { darwinDialogAdapter, darwinMenuAdapter } from "crust/native/darwin"`
- Windows: `import { windowsDialogAdapter, windowsTrayAdapter } from "crust/native/windows"`
- Linux: `import { linuxDialogAdapter, linuxTrayAdapter } from "crust/native/linux"`

Each export is a static re-export of that platform's modules only. A compiled bundle embeds exactly
one platform's set: a Windows build imports `crust/native/windows` and carries no AppKit code, a
Linux build imports `crust/native/linux` and carries no AppKit or Win32 code. There is no bare
`crust/native` entry. Do not reach into `node_modules/crust/src/platform/...` or call
`import.meta.resolve("crust")`: neither survives a compiled binary, where the package root is
`/$bunfs/root`.

## CLI

| command | does |
| --- | --- |
| `crust init <dir> [--react\|--next\|--svelte\|--vue\|--solid] [--github]` | scaffold into an empty directory; `--github` also writes the GitHub release workflow |
| `crust workflow [dir]` | write the GitHub release workflow into an existing app |
| `crust wrap <url> [--name <name>] [--icon <file>] [--dir <dir>] [--offline] [--site] [--depth <n>] [--max-pages <n>] [--max-bytes <n>]` | scaffold an app that shows one page: reads the page's `<title>` and icon, writes `browser.origins` for that origin, and a chrome page that opens it. A bare host is read as `https://`; `http:` and `https:` are the only schemes. A failed page read is a note, not a failure. With neither `--dir` nor `--name`, an empty current directory is the app and a non-empty one gets a `<host>` subdirectory; either flag keeps the old `<dir>/<name or host>` target, which must be empty apart from `.DS_Store`. `--offline` bundles the page and its same-origin assets, embedded by `crust build` and served from the app's own origin: a root-absolute reference lands at the bridge root (`/x/y.js` at `public/x/y.js`) so a runtime `fetch` resolves, a relative one beside the document under `public/site/`, and a bundle path that would take one of the chrome's own `public/` files is refused and named in the notes; it is the one mode that can refuse, and a page longer than its 8 MiB page cap is refused rather than bundled as a truncated document. `--site` crawls the whole site instead of one page: it implies `--offline`, follows same-origin `<a>`/`<area>` links to depth 1, 50 pages and 64 MiB by default (`--depth <n>`, `--max-pages <n>`, `--max-bytes <n>`), writes each page as `public/site/<path>/index.html`, prints a `pages`/`assets`/`skipped` report naming every external host, cap that bit, non-HTML page and failed request, fails when zero pages bundle, and is the only run that sets `browser.spaFallback` so an uncrawled client-side route is answered with the entry shell |
| `crust dev [file]` | watch the backend, restart on change, keep the frontend's own dev server |
| `crust build [file]` | compile with `bun compile --trim`, AOT by default and needing Bun 1.5.0 or newer; AOT type-checks the whole graph, so a type error fails the build, and `--no-aot` is the escape hatch, a JIT binary with no type gate. **macOS** assembles `X.app` in `dist/` and ad-hoc signs it. Linux/Windows produce the flat binary. `--sign --notarize --dmg` add the release stages in that order |
| `crust package [--format <fmt>]` | release artefact for **this** host: `dmg` on macOS, `appimage` on Linux, `nsis` on Windows. No flag means the host's own format; naming another platform's format is a usage error, so build each installer on its platform |
| `crust doctor` | one line per launch check, exit 1 on any failure |
| `crust test [file] [--seconds <n>] [--dir <path>] [--config <path>] [--entry <path>]` | launch once in dev mode, run `[file]` (default `test.ts`) as a plain Bun script, exit with its code; `--seconds` is the whole-run deadline (default `120`). The run sets `CRUST_TEST=1`, `CRUST_TESTING_ACTIVATION=never` and `CRUST_TESTING_SPACE=own`, grants `testing:*` plus `window:capture` with no config edit, puts `drive`/`capture` on the file's globals (or `import { connectTestApp } from "crust/test"`), and writes one evidence directory per run under `.crust/test/` |
| `crust migrate --check [dir] [--json]` | read an Electron project and report what maps, what needs a shim and what must be rewritten; `--json` for the machine-readable report |
| `crust perf record --app <project-dir> --seconds 10 --out perf.json [--format json\|text]` | launch with the perf sink on and write one sample per second; `--app` is a directory with `index.html`, a project directory with `public/index.html`, or a bundle with `Contents/Resources/public/index.html`, never a bare binary; `--seconds` is the sampling duration, and a run in which the renderer never painted is refused with exit 2 and no file. `--format` defaults to `text`, which prints one headline `fps=<fps> p50=<ms>ms p95=<ms>ms long=<n> heap=<MB>MB`; `json` prints the summary, meta and out path as one JSON line |
| `crust perf diff before.json after.json [--tolerance 5]` | per-field deltas with a direction per field; exit 1 when a metric regressed past the tolerance |

`--dir <path>`, `--config <path>` and `--entry <path>` (backend entry relative to `--dir`; default `src/main.ts`, then `main.ts`) work on all of them. A repeated string flag keeps its last value, a non-string value is refused by name, and tokens after a literal `--` are positionals that `--help`/`--version` do not scan.

`crust sign`, `crust dmg` and `crust notarize` are gone, each prints `crust: unknown command "<verb>"`. Use the `crust build` stages in order: build → ad-hoc sign → `--sign` → `--notarize` → `--dmg`. `--notarize` needs `--sign`; the dmg is built from the stapled app and is not itself notarized.

## Signing, and where it stops

`crust build --sign` seals a hardened-runtime signature with whatever identity `CRUST_SIGNING_IDENTITY` names. Measured on disk with an Apple Development certificate: `flags=0x10000(runtime)` and a passing `codesign --verify --strict --deep`. The entitlement pair is conditional, an app shipping a prebuilt shim gets `allow-jit` only; an app compiling the shim at launch also gets `allow-unsigned-executable-memory`.

That proves the signature and the entitlements, not that the app opens on another Mac. An Apple Development certificate signs for development, not for distribution. Distribution needs a **Developer ID Application** identity plus a notarised ticket; neither ships with crust, and notarisation needs credentials: `CRUST_NOTARY_PROFILE` (a `notarytool` keychain profile made with `xcrun notarytool store-credentials`; it wins when set) or one-shot `CRUST_NOTARY_APPLE_ID` with `CRUST_NOTARY_PASSWORD` and `CRUST_NOTARY_TEAM_ID`. Without both, a recipient's Gatekeeper refuses the bundle exactly as it refuses an ad-hoc build.

**One line:** a build that stays on your machine is fine with an Apple Development identity or an ad-hoc signature; a build you hand to someone else needs `CRUST_SIGNING_IDENTITY` set to a *Developer ID Application* identity, a notarisation submission (`crust build --sign --notarize`, with a `notarytool` profile), and a stapled ticket.

## Performance

`perf` is an **opt-in plugin**, so it is absent from the namespace table above: an app adds it to its
plugins, then the page can call `perf.sample`, `perf.frameReport`, `perf.overlay({ enabled })`,
`perf.sinks` and `perf.reset`. Without it every call answers `not-implemented` with
`requires: "perf plugin mounted"`.

```ts
// main.ts
import { app } from "crust";
import { createPerfPlugin } from "crust/plugin";

app.use(createPerfPlugin()); // mounts the runtime half; perf.sample answers from here
```

From the page, `invoke(plugin, command, args)` is the plugin form, while `invoke(name, args)` routes to
`app.invoke`:

```ts
await window.crust.invoke("perf", "overlay", { enabled: true });
const sample = await window.crust.invoke("perf", "sample");
```

- `perf.sample()` returns `{ at, frame, runtime, invoke, events, log }`;
  `frame` is `null` until a page has called `perf.frameReport({ fps, p50, p95, worst, longTasks,
  framesDrawn })`, because only the page can see its own `requestAnimationFrame` deltas. `null` means
  "no page half reported"; "nothing was drawn" is a non-null frame with `framesDrawn === 0`, and an
  occluded window is reported by that zero, never as a fabricated `0 fps` frame.
- `perf.overlay({ enabled: true })` mounts the debug overlay: frames drawn, fps, frame-time p50/p95/worst,
  long tasks, runtime event-loop delay and the three busiest plugins by invoke count.
  Exclusion from a production build is by bundle entry, not by a capability: the example's production
  bundle has zero occurrences of the panel marker, and `mountOverlay` has no capability check.
- `crust perf record` / `crust perf diff` write and compare the same numbers headlessly, which is how a
  performance change gets a before/after instead of an opinion.
- The overlay module imports from `crust/perf/overlay` (`mountOverlay`, `MARKER`); it is page code with no
  bridge or plugin imports, and the subpath exists so a production entry never resolves it.

The measured costs and the honest comparison with Tauri and native-Rust frameworks are on the
[performance page](/docs/guides/performance).

## Validate an app

There is no `report` command: evidence is the doctor's lines, the build's exit code, and the
process's own stdout. Check in that order, each layer answers a question the one before cannot.

**`crust doctor`** prints `crust doctor, <dir>` and then one aligned line per launch check, in the
order a failure happens: `  <name>  [ok|fail|note] <detail>`. The names are `platform` (macOS x64 or
arm64), `bun`, `config`, or the single file that needs none, `macos` against
`build.minimumSystemVersion`, `shim` (the C shim compiled with `cc()` exactly as launch compiles it),
`bridge` (the app's own derived port bound and one invoke answered `pong`, then released), `dev port`
/ `dev url` only when `dev.url` is set, `backend` (`src/main.ts`, else `main.ts`), `dev watch` for a
page written as `.ts` when `dev.url` is set, `single` for a single file's page bundle, `window` (the
platform module imported), `source` (one line when the trap scan is clean, or a `trap` line per
fatal pattern in your own source), `assets` (what a build would embed), `templates`, and `bundle`
with `gatekeeper` when a `.app` is in `dist/`. After those lines comes the `extensions` block: the
compilers, then a verdict per native source file, or one line when the project has no `native/` dir.
Exit 0 ends `all checks passed`; any `[fail]` ends `N checks failed` on stderr with
exit 1. It needs no build: with nothing in `dist/`, `bundle` is a `[note]` telling you to run
`crust build` first. A red line is the check that refused, in its own words, a `bridge` note about a
busy port means the page origin moves and origin-scoped storage does not follow, and a red `assets`
line names the missing directory and the command that should produce it, which is the blank window's
usual cause.

**`crust build`** is the second layer, and its exit code is the verdict: `0` after lines for
`assets`, `binary`, `app`, `sign` and `gatekeeper`, or `1` with `crust build: <reason>` on stderr
naming the thing to fix, a missing `app.icon`, no backend entry, a frontend command that failed.
macOS assembles `dist/<app.name>.app` around the compiled binary and ad-hoc signs it, printing
`sign  ad-hoc (codesign --sign -)` and `gatekeeper  refused on another machine until a Developer ID
signature exists`: a build that runs here is not yet a build that runs for a recipient. Linux and
Windows produce the flat `dist/crust-app` (`crust-app.exe` on Windows) and print
`sign  none, codesign is macOS-only`.

**Run the binary, not `open`.** The build's closing line suggests `open <path>`, but `open` goes
through LaunchServices: it can raise a Gatekeeper dialog and it never tells you which process ran.
Launch the executable inside the bundle instead, `dist/<app.name>.app/Contents/MacOS/crust-app` on
macOS, the flat binary elsewhere, and keep its stdout, because that is the only output you get.

**The round trip is the proof.** Both directions work when a handler's line appears after a page
call. `examples/hello/main.ts` prints this for one window and one `invoke("greet", { name })`:

```
  window    Hello crust is open, 900x640
  greet     hello Ada (page call answered)
```

`window` means the window mounted and `ready` ran; `(page call answered)` means the page's
`window.crust.invoke` crossed the bridge, reached the handler and came back. A window with no such
line means the call never left the page or was refused, read that as transport, not as a rendering
fault.

**What a failure looks like.** The codes below are the bridge's vocabulary, and a refusal rejects
with one rather than failing silently. `forbidden` is the first a new app meets: a namespace the
page calls needs both an action and a `grants` entry for that window's label (`security` above says
why). `bad-origin` is the second: `dev.url` without `strictPort` moves the port under a running
page.

**The run's own record is on disk.** crust logs the run itself, app and window lifecycle, every
invoke with `durMs` and a `code`, page console and errors, as JSON lines in
`~/Library/Application Support/<app.id>/logs/app.jsonl`, rotating into `app.1.jsonl`… and keeping
framework `warn` and above in `errors.jsonl`. `logging.dir` (default `"logs"`, relative to the app's data directory), `logging.maxBytes` (default `5242880`) and `logging.generations` (default `3` kept archives) set the files; `logging.console` (default `false`) mirrors records to the terminal, warn and error only in a built app and every level under `crust dev`. Fatal exits, signals and refused launches also write
`app.error`, `app.quit` (with its signal reason) and `app.refuse` records before exiting, and
`app.start` carries `parentPid` and `tty`. Your own code writes to the same file with `import { log } from
"crust"` and `log.info("sync finished", { files: 12, ms: 340 })`, the fields land as JSON, `source`
is `app`, and the configured level filters it like any framework line. Read the tail from the page
with `window.crust.invoke("logging", "tail", { level, source, since, limit })`, or let `crust dev`
stream lifecycle and refusals to the terminal, it starts at `info`, and the level is `--log-level
debug` for one run, `CRUST_LOG=debug` for a shell, or `logging.level: "debug"` in `crust.config.ts`;
`debug` adds a line per invoke.

## Test an app

`crust test` launches your app once, runs one plain Bun script against its page, and exits with that
script's exit code. Against the plain scaffold, whose `#answer` shows `hello crust` after the `greet`
round trip, a complete test is three lines in `test.ts`:

```ts
await capture.waitForText("#answer", "hello crust");
await drive.click("#answer");
await capture("main");
```

Then `crust test`. `[file]` defaults to `test.ts` in the project directory, runs as a plain Bun
script with no test framework, and `--seconds <n>` is the whole-run deadline, default `120`. Nothing
to configure: the run sets `CRUST_TEST=1`, `CRUST_TESTING_ACTIVATION=never` and
`CRUST_TESTING_SPACE=own` (macOS), and grants `testing:*` plus `window:capture`. A driven run is a
dev-mode runtime, so a built app is not testable this way. Nothing to import either: the runner sets
`drive`/`capture` globals before importing your file; `import { connectTestApp } from "crust/test"`
opens its own connection to the same run, reading the handshake again and probing the console itself,
rather than reusing the runner's.

**`window.capture { label }`** answers `{ ok, label, width, height, scale, png }`. `png` is base64
with no `data:` prefix, and `width`/`height` are page pixels, the point size times `scale`, so a
900×640 window on a Retina display comes back 1800×1280 at `scale: 2`. It is the webview's own
render, never the display: no Screen Recording grant is asked for and none is needed, and a platform
whose webview cannot render a picture answers `not-implemented` naming the API rather than falling
back to a screenshot of the screen.

A window WebKit has never composited cannot be captured: `no-completion` when the completion never
fires (`handler-error` after 5000 ms); `no-picture` when it fires with nothing drawn. That covers a
window ordered out before it drew and one created at off-screen coordinates; a window on a Space the
user is not looking at still composites and captures, so `testing.space` does not need `prime`.
A probe taking a screenshot while a fullscreen app owns the active Space is the case measured below:
it need not answer `no-completion` at all. Pass
`window.capture { label, ignoreOcclusion: true }` from automation to disable WebKit's occlusion
detection for that one capture and restore it afterwards; it is unsupported SPI, it never activates or
moves anything, and a WebKit update that drops the selector answers the named `occlusion-unavailable`
code instead of stalling. Do not use it in a shipped screenshot path, show the window instead. For a
hold that survives across commands, use `testing.hold` below.

`ignoreOcclusion` cannot wake a view WebKit has already stopped compositing, which is the state a
probe is in when its window never drew. For that, `window.capture { label, prime: true }` sets the
window's composited bit through unsupported private AppKit SPI for one capture and restores it
afterwards; in the fullscreen state measured below, the answer without it is an `ok: true` blank
picture, not `no-completion`. Harness-only: a production bundle answers `prime-unavailable` before
anything is sent, because a shipped app that needs a screenshot should show or activate its window
rather than reach for private API.

**Long-lived hold.** `testing.hold { label, ttlMs? }` takes both bits above, the WebKit occlusion
disable and the AppKit composited bit, and keeps them up under `label` until `testing.release
{ label }`, TTL expiry, window close or app exit. It is harness-only (`CRUST_TEST=1`) and needs no
`prime` argument: the composited bit stays up across captures and evals, and a capture racing the
hold only adds to the same ref count, so its cleanup cannot restore a bit under a live hold. `ttlMs`
is an integer in `1..600000` milliseconds, `30000` by default; an out-of-range value is
`bad-request`, never clamped. The answer is `{ ok, label, ttlMs, expiresAt }`; `release` answers
`{ ok, label, released: true }`. `label` is required and non-empty on both, it is the hold's
registry key for release, with no first-window default. No answer is `ok` unless both bits were
actually held, and a failed hold releases whatever it took before answering.

Named failures, all typed `{ ok: false, code, message }` values rather than thrown errors:
`occlusion-unavailable`, "crust: testing.hold: harness-only occlusion hold is unavailable in a
production bundle; no hold was started", or "crust: testing.hold: unsupported WebKit
_setWindowOcclusionDetectionEnabled: is absent on this macOS; no hold was started";
`prime-unavailable`, "crust: testing.hold prime-unavailable: the harness-only composited-bit
override cannot be used here; no hold was started";
`duplicate-label`, "crust: testing.hold: a hold labelled ${JSON.stringify(label)} is already
active; release it first or pick another label";
`not-found`, "crust: testing.release: no hold labelled ${JSON.stringify(label)}", or "crust:
testing.release: hold ${JSON.stringify(label)} has expired and was already released";
`bad-request`, 'crust: testing.hold: "label" must be a non-empty string when given, got
${JSON.stringify(label)}' or 'crust: testing.hold: "ttlMs" must be an integer in 1..600000, got
${JSON.stringify(ttlMs)}'; `unknown-plugin`, the gate is off, so no `testing` namespace exists;
`not-implemented`, a platform without the hold/release adapter pair, naming the pair in `requires`.

A hold is for driven runs and pixel work, not for performance numbers: once an inactive window's
display link suspends again it renders 0 fps, so a frame count taken through a held probe measures
the harness, not the app. Time frames with the window active or through the perf harness's own
dev-only probe scaffold, and fail when the drawn frame count is zero.

An `ok: true` capture promises a picture, not that the page drew content: a view WebKit never
composited used to answer `ok` with a one-colour PNG. That state now answers `handler-error` naming
`no-picture`, and the refusal needs both a flat image and a view that reports it never composited, a page that genuinely draws one colour is unaffected. A probe that must capture such a view passes
`prime: true` (harness-only, documented above); a shipped app cannot, and shows its window instead.

Measured on this machine with a fullscreen Ghostty frontmost and the probe window off its Space, the
reported condition, confirmed:

```text
capture bare:                 1373ms ok blank  width=960 height=640 scale=2 bytes=12214 pixels=614400 opaque=614400 colours=1 differing=0
capture ignoreOcclusion=true:    40ms ok blank  same numbers
capture prime=true:              34ms ok real   bytes=12248 pixels=614400 opaque=614400 colours=4 differing=460800
```

`prime` is confirmed in that state: bare and `ignoreOcclusion` are useless there, both return a
blank picture, and `ignoreOcclusion` only cuts the 1373 ms blank answer to 40 ms, while `prime`
returns a real four-colour picture in 34 ms. The dangerous part is the blank answer: the capture
answers `ok: true` with a valid PNG of 12214 bytes, 614400 opaque pixels, one colour and zero
differing pixels, instead of the `no-completion` error. `ok` promises a picture, not that the page
drew anything. That image is indistinguishable from a genuinely blank page by looking at it alone, so
a caller that treats `ok` as "content captured" saves a solid-colour screenshot and reports success.
A probe that must have real content uses `prime` and checks the pixels for itself; `ok` alone is not
that check.

**`browser.capture { label }`** is the picture of an embedded browser surface, which `window.capture`
cannot see: the surface is a native sibling view, so it is missing from the app's own webview render.
It answers `{ ok, width, height, scale, png }` at the surface's page pixels, an unknown label is
`not-found`. `capture` is macOS-only: WebView2 needs an `IStream` for `CapturePreview` and WebKitGTK's
`get_snapshot` answers a cairo surface, so both name the call instead of screenshotting the screen. The
surface itself works on all three.
The embedded page carries no bridge token and no `window.crust`.

**`testing`** drives that same page. Every command takes `label` too, omitted means the app's first
open window, except `hold` and `release`, where `label` is required as the hold's registry key.

| command | args → answer |
| --- | --- |
| `click` | `{ selector }` → `{ ok, clicked }`, scrolls into view, focuses, then clicks |
| `clickAt` | `{ x, y }` → `{ ok, clicked }`, whatever `elementFromPoint` finds there |
| `type` | `{ selector, text }` → `{ ok, value }`, the field read back |
| `key` | `{ key, modifiers? }` → `{ ok, key, modifiers, target }`, `target` being the tag it reached |
| `hover` | `{ selector }` → `{ ok, hovered }`, `mouseover` then `mousemove` at its centre |
| `scroll` | `{ by?, to?, selector? }` → `{ ok, x, y }`, exactly one of `by: {x?,y?}`, `to: "top"\|"bottom"`, `selector` |
| `query` | `{ selector }` → `{ ok, exists, visible, rect, text, value, attributes }` |
| `waitFor` | `{ selector, timeoutMs? }` → `{ ok, found, waitedMs }`, 5000 ms by default |
| `console` | `{ since? }` → `{ ok, hooked, entries }`, each entry `{ level, args, at }` |
| `hold` | `{ label, ttlMs? }` → `{ ok, label, ttlMs, expiresAt }`, bounded occlusion + composited hold |
| `release` | `{ label }` → `{ ok, label, released: true }`, ends that hold early |
| `drag` | `{ from: {x,y}, to: {x,y}, steps?, button?, modifiers? }` → `{ ok, dragged }` |
| `dragEnter`/`dragOver`/`dragLeave`/`drop` | `{ x, y, files? }` → `{ ok, type, defaultPrevented, target, files }`, a real `DragEvent` with a real `DataTransfer` |
| `eval` | `{ expression, awaitPromise? }` → `{ ok, value }`, the expression's JSON result |
| `clickWindow` | `{ label?, x, y }` → `{ ok, before, after, changed, hasFocus, hitView, hitIsTarget }`, posts a real mouse down/up, never moves the cursor |
| `makeKey` | `{ label? }` → `{ ok, wasKey, isKey }`, makes the window key without activating |
| `pointerDown`/`pointerMove`/`pointerUp` | `{ x, y, button?, buttons?, pointerId?, modifiers? }` → `{ ok, down/moved/up }`, dispatched `PointerEvent` + `MouseEvent` |

A selector that matches nothing is `not-found`, except in `query`, which answers `exists: false`
instead, so `query` is the call when the absence is the finding. `value` is `null` for an element
with no value, keeping `""` distinguishable. `visible` checks ancestors too: `display: none` or `opacity: 0` on a parent hides the child, while an overriding `visibility` on the child still shows. A page success answer whose declared fields are missing or of the wrong type is `handler-error` naming the field, not a cast. `console` reads what the page-world tap recorded from
document start, filtered by millisecond `since`. The tap is installed at document start on every page
crust serves, and `crust/vite` injects it ahead of the client on a `dev.url` page, so both record; a
run that connects before the navigation commits waits up to 5000 ms for the document, then answers. A
loaded page with no tap answers `not-implemented`. The entries are in the answer and in the
`page.console` log records, never a file in the run's evidence directory, which holds the app log and
the test's own stdout and stderr.

The gate behind those calls is the run's env, not a config edit: `crust test` starts the app with
`CRUST_TEST=1`, which registers `testing` (without it every call answers `unknown-plugin`, and a
shipped build has no `testing` namespace at all). The commands **drive the page with DOM events, not
OS input**, so nothing moves a cursor and no Accessibility grant is involved; a synthetic `key` is
one `KeyboardEvent` the page sees and no browser default follows it, so `key: "Enter"` submits
nothing.

Native `testing` evals use a 30 000 ms wall-clock liveness budget with a pump-progress gate: a
starved runner pauses the deadline, but a hidden low-QoS page that answers 22 s later now passes.
`crust: eval timeout id=… waited=[…] wall=…ms progress=…->… frames=…->… visibility=…->… heartbeat=…->…`
prints the states: rAF frames show visibility, a setInterval heartbeat shows liveness. A
`dropped completion … elapsed=…ms` line is a late answer, not a lost one; `waitFor`'s own
`timeoutMs` is a separate wall-clock poll.

Those commands never need the app active, and a `crust test` launch does not activate to get them:
the run sets `CRUST_TESTING_ACTIVATION=never` and `CRUST_TESTING_SPACE=own` (macOS), so it never takes
focus or the human's Space, and hands focus back after a run that opted in with
`testing.activation: "always"`. Under the default an AX read answers `needs-activation` by name;
page driving and capture need no activation in any mode.

That is also why `type` does not assign `.value`. A plain assignment leaves a framework's tracker
holding its own copy of the value, so React sees no change, re-renders nothing, and the test passes
over a stale field. `type` calls the prototype's value setter, under the tracker, then dispatches a
bubbling `input` event, and answers the field's own value read back after it.

A run is a few calls and a second look, in the test file's own globals:

```ts
await capture.waitFor("#save");
await drive.type("#title", "Ada");
await drive.click("#save");
const status = await capture.query("#status");
await capture("main");
```

`status.text` is what changed and the `png` is what the page looked like. Capture one at a time, a second capture supersedes an unanswered first, and one WebKit does not answer within 5 s fails
rather than hangs. Under `crust test` both namespaces are granted in-process, so no capabilities edit
is needed; a shipped build cannot be driven this way at all.

## Failure codes

`unauthorized` (401), `forbidden` (403, capability refused), `bad-origin`, `not-found`,
`unknown-plugin`, `unknown-command`, `bad-json`, `bad-request`, `handler-error`, `too-large`,
`too-many-requests` (429, over 32 in flight on one token or 48 bridge-wide with no slot in 40 ms),
`not-implemented`, `outside-scope` (403, an `fs` path resolving outside every `fs.scope` prefix).
`preview-failed` means the panel exists but this `show`/`hide` call refused it, with the native reason
and no `requires` field, `not-implemented` is only for a platform with no panel. `shell` answers a
typed `{ ok: false, code, message }` value instead of rejecting, with its own codes
(`program-not-allowed`, `program-outside-root`, `cwd-not-allowed`, `env-not-allowed`, and others).
`install-in-progress` is a typed `updater.install` refusal of a second concurrent install of one
verified path; `terminal-limit` is `pty.open` past the live terminal cap.

## Gotchas that cost time

- **`forbidden` is a missing grant, not a bug**, add the namespace's capability to that window
  label's `grants`; `security` above has the rule.
- **`dev.url` must be `strictPort`.** A port move is `bad-origin` on every invoke.
- **`app.icon` is a PNG**, not SVG/ICO. A missing file fails the build by name.
- **Builds are host-only.** `crust build` has no `--target`; the release workflow builds the other
  platforms.
- **Only macOS gets an `.app` and signing.** Off darwin the product is `dist/crust-app(.exe)`, and
  the updater refuses `unsupported-platform`.
- **A window's URL must be same-origin as the bridge** unless `dev.url` names it. Absolute foreign
  origins are refused.
- **`bun test` in your app is yours, not crust's**, crust's own suite is not part of your project.
- **`security.microphone` grants capture in a built macOS bundle only**, `crust dev` denies
  `getUserMedia` because an unbundled run carries no purpose string, and Windows and Linux deny it
  today; test capture in a `crust build` app.

## Full reference

`/docs/start/first-app`, `/docs/reference/config`, `/docs/reference/api` (the namespace index: the
command reference runs one page per area, `api-app`, `api-desktop`, `api-fs`, `api-ui`,
`api-updater`, `api-web`, `api-window`), `/docs/reference/errors`, `/docs/guides/*` (one guide per
plugin), `/docs/limits` (what crust does not do, stated before you build on it).
