# crust 🦀

crust builds desktop apps from Bun and the WebView already on the machine. No Rust, no bundled Chromium, no native build step.

Install the skill and let it cook!

> **Early Product.** APIs change slightly between minor/patch versions but you are very welcome to test it. The latest version is recommended as it includes important fixes, but read the CHANGELOG before you upgrade.
>
> **Always use the latest version.** Older versions contain serious, known defects that can cause real damage; do not stay on an old release.
>
> **Any Issues or PRs are welcome.** A brief bug report with the version is enough and helps me a lot, especially if you are on Linux or Windows.

[![release](https://img.shields.io/github/v/release/JeffreyJYZ/crust?style=for-the-badge)](https://github.com/JeffreyJYZ/crust/releases/latest)
[![ci](https://img.shields.io/github/actions/workflow/status/JeffreyJYZ/crust/ci.yml?branch=main&style=for-the-badge)](https://github.com/JeffreyJYZ/crust/actions/workflows/ci.yml)
[![platforms](https://img.shields.io/badge/platforms-macOS%20%7C%20Linux%20%7C%20Windows-blue?style=for-the-badge)](https://crust.jyz.land/docs/reference/platforms)
[![license](https://img.shields.io/badge/license-MIT-green?style=for-the-badge)](package.json)

## ✨ Why crust

- 🦀 **A page calls native directly.** Windows, dialogs, tray, files and SQLite through `window.crust.invoke`. No IPC schema to design and no native module to write.
- 🪟 **The OS WebView.** WKWebView on macOS, WebKitGTK on Linux, WebView2 on Windows.
- ⚡ **You write one language.** TypeScript on both sides, with the power of Bun AOT for speeds that rival native languages.
- 🔧 **Nothing to build before `run`.** A prebuilt C shim ships beside the binary; only when none is present does the TinyCC inside Bun compile it at launch.

## 🚀 Quickstart

```sh
brew install JeffreyJYZ/tap/crust            # macOS and Linux; the formula tracks the newest tag
crust init my-app --react                   # also --next, --svelte, --vue, --solid, and more
cd my-app && bun install && bun run dev
```

A plain app window over any site, with one title bar:

```sh
crust wrap https://bun.com --offline --name bun   # or drop --offline to load pages live
cd bun && bun install && bun run build
```
Don't have Homebrew? Use a [release binary](https://github.com/JeffreyJYZ/crust/releases/latest): Linux `crust-<version>-linux-x64`, Windows `crust-<version>-windows-x64.exe`.

- 🦀 **Bun global:** name no version here; every release publishes the exact `github:#v<version>` specifier on the [install page](https://crust.jyz.land/docs/start/install), so copy the current one there. That page also covers release binaries, a checkout and a standalone executable.
- ⚠️ **No npm package:** `bun add crust` fetches an unrelated 2020 package, and a bare `github:JeffreyJYZ/crust` follows whatever a stale `bunx` cache resolved first.
- 🧱 **Other modes:** plain `crust init my-app` is HTML with no bundler, and `crust dev app.tsx` runs a single file with no config.

## 🧩 Features

| Feature | What you get |
| --- | --- |
| **Most distinctive** | |
| 🪟 Windows | Create, focus, resize and close multiple real windows from the page. |
| 📑 Menus and tray | App menus, context menus and a menu-bar tray that fires into the page. |
| 🔒 Scoped filesystem | Read and write real files, narrowed by `fs.scope` prefixes in config. |
| 🧪 Testing | Drive and capture a real WebView page with no cursor and no screen grant. |
| 🌐 Embedded browser | A second WebView surface with bounds, navigation and capture on macOS. |
| **More capabilities** | |
| 🗄️ SQLite | Open named databases, run SQL and read rows through `bun:sqlite`. |
| 📂 Dialogs | Native open and save panels with filters, non-blocking. |
| 🔗 Deep links | Register a `urlScheme` and receive URLs through the `deep-link` plugin. |
| ⬆️ Update and autostart | Signed updater plus OS autostart, both configured in `crust.config.ts`. |
| 📦 Sidecars | Bundle executables beside the binary and spawn them from the page. |
| 🛡️ Permissions | Capabilities and per-window grants, deny by default when configured. |
| **Small but meaningful** | |
| 📋 Clipboard | Read and write text or PNG images. |
| 🔔 Notifications | Deliver native notifications with a permission flow. |
| 📈 Performance | Mount the `perf` plugin, then record and diff frame numbers headlessly. |

Every namespace has a page in the [command reference](https://crust.jyz.land/docs/reference/api).

## 🧑‍💻 A small demo

The backend is Bun. A command is a function in `main.ts`:

```ts
import { app } from "crust";

async function main(): Promise<void> {
	app.command("greet", ({ name }) => `hello ${name}`);
	await app.run();
}

main().catch((error: unknown) => {
	console.error(error);
	process.exit(1);
});
```

The page calls it by name and gets the return value back:

```ts
await window.crust.ready;
const greeting = await window.crust.invoke("greet", { name: "Ada" });
```

`invoke(name, args)` routes to your command. `invoke(namespace, command, args)` calls a built-in plugin, for example `invoke("fs", "list", { path: "." })`. A built-in needs its own capability and a grant for that window label. The [first app guide](https://crust.jyz.land/docs/start/first-app) walks through the config files.

## 🖥️ Platform support

| Platform | WebView | Build output | Requirements |
| --- | --- | --- | --- |
| macOS 13+ | AppKit + WKWebView | `.app`, ad-hoc signed | An ad-hoc build is refused by Gatekeeper on other machines; `--sign` needs a Developer ID |
| Linux | GTK3 + WebKitGTK 4.1 | flat binary | Needs GTK3 and WebKitGTK 4.1; `libc6-dev` only when the prebuilt shim is missing and TinyCC has to compile it |
| Windows | Win32 + WebView2 | flat `.exe` | Needs the WebView2 runtime; no DPI-awareness declaration |

All three ship x64 and arm64 release binaries. `browser.capture` is macOS only, WebView2 and WebKitGTK answer `not-implemented`. See [platforms](https://crust.jyz.land/docs/reference/platforms) and [limits](https://crust.jyz.land/docs/limits).

## 🛠️ Development

```sh
bun run check:incremental # bun check -i: retype only what changed since the last run
bun run lint              # bun lint over src and scripts; warnings are advisory, errors fail
bun run lint:fix          # the same, autofixed
```

`bun run typecheck`, `bun run test` and `bun run format` cover the full typecheck, the suite and
the formatter. `bun check -i` writes `tsconfig.bun-check.tsbuildinfo` next to `tsconfig.json`; it
is gitignored. The full gate and its traps live in [AGENTS.md](AGENTS.md).

## 📚 Links

- 📖 [Docs](https://crust.jyz.land) · [Install](https://crust.jyz.land/docs/start/install) · [First app](https://crust.jyz.land/docs/start/first-app)
- 🤖 [SKILL.md for agents](https://crust.jyz.land/SKILL.md) · [Command reference](https://crust.jyz.land/docs/reference/api)
- 🧱 [Design notes](https://crust.jyz.land/docs/design) · [Evidence](https://crust.jyz.land/docs/evidence) · [Limits](https://crust.jyz.land/docs/limits)
- 🤝 [Contributing and traps](AGENTS.md) · [Changelog](CHANGELOG.md) · [MIT license](package.json)

## ⭐ Star crust

If crust saved you a Rust toolchain, star the repo: [JeffreyJYZ/crust](https://github.com/JeffreyJYZ/crust).
