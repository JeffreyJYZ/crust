# Lane C: what a GPU-native framework pays before its first frame

Read-only, no build. Sources: `~/dev/experiments/rune` at `5a46ad3ed` (live clone), its vendored
`fontique 0.12.0` / `parley 0.12.0`, and this repo's launch path. Every "published" number is
quoted from the file named beside it; nothing was measured in this lane.

## 0. The runtime premise is wrong

The brief expects "Rune's wasm runtime (wasmtime) versus crust's Bun process". Rune's desktop
runtime is not wasm and has no wasmtime: `rg wasmtime` over the clone and its `Cargo.lock` finds
nothing, and `crates/rune/Cargo.toml` is native Rust over `wgpu ~30`, `winit 0.30`, `parley`,
`swash`, `taffy`. Wasm exists only as a `wasm32` target (`web-sys`, `wasm-bindgen`); scripting is
Luau (`crates/rune-luau`). So the real pairing is **native Rust + wgpu/winit** against **Bun +
WKWebView + a loopback bridge**.

## 1. Steps between exec and first presented frame

p50 unless stated. "Known" = published in that repo; "inferred" = reasoned from source.

| Step | Pays | Cost if published | Evidence | Kind |
|---|---|---|---|---|
| dyld + runtime static init | both | Swift probe 13.6-16.2 ms; crust shipped start to entry 24.6 ms; Rune research estimates 10-15 ms for a static Rust hello-world | `scripts/perf/gpu/metal/results.json` (`execToMain`), `15-startup-shipped.md` stage table, Rune `research/13-research-latency-startup.md:49` | known / estimate |
| args, env, tooling start | both | not published | Rune `window/event_loop.rs:69-70`; crust `src/app.ts:144-151` | inferred |
| `NSApplication` launch, run loop, menu | both | crust: finish-and-menu 10-13 ms first, 1.4-1.9 second, deferring gives a white bar | Rune `event_loop.rs:81-93`; crust `17-startup-objective.md` section 5 | known (crust) |
| window creation (NSWindow, content view) | both | crust bare floor 112 ms for window + WKWebView together | Rune `window/create.rs:46-116`; crust `src/platform/darwin/window-create.ts:66`; `10-startup-bare.md:28` | known (crust) |
| Metal device + command queue | Rune | **77 ms** (`mainToQueueMs`) at load 16.56 | Lane B `scripts/perf/gpu/metal/results.json` row `device`; Rune `render.rs:491,521` | known (Lane B, contaminated) |
| CAMetalLayer + surface + configure | Rune | inside the window rows below; no split published | Rune `window/create.rs:148-222` | inferred |
| shader library + uber pipeline | Rune | **85 ms cold, 0.6 ms warm** (`Renderer::new`); 232 ms before precompiled metallib | Rune `render/metallib.rs:198-202`; `site/src/pages.tsx:594-601` | known |
| effect / lighting / blur pipelines | Rune | none; compiled from WGSL on first use, so a first frame that draws them pays on a cold cache | `render/first_use.rs:25-51`; `site/src/pages.tsx:647-650` | known (qualitative) |
| font system: embedded Inter + 6 system files | Rune | none. Registers ~1.25 MB Inter, then mmaps SFNS 7.9 MB, Apple Symbols 895 KB, Menlo, and **Apple Color Emoji at 192 MB**, after walking `/System/Library/Fonts` | `tooling.rs:163` -> `text.rs:235,317-334`; `text/system_fonts.rs:23-30,224,366-386` | inferred (unpublished) |
| first view build + tree layout | Rune | none; its `perf_warn` launch instrument only warns when app work passes 100 ms | `window/create.rs:371-397`; `tooling/perf_warn/launch.rs:12-14` | inferred |
| first frame drawn inside window creation | Rune | 30 ms sooner idle, ~150 ms sooner busy (published win) | `window/create.rs:390-397`; `site/src/pages.tsx:655-676` | known |
| accessibility adapter | Rune | nothing until a client listens | `window/create.rs:100-103`; `crates/rune/Cargo.toml` feature note | inferred |
| display link, shadow, fullscreen watch | Rune | none; several AppKit observers per window | `window/create.rs:294-311` | inferred |
| Bun module graph / plugin registry | crust | shipped 24.6 ms to entry total; dev import alone 27.0 ms; import graph cut 20.47 to 10.53 ms | `15-startup-shipped.md`; `17-startup-objective.md` section 4 | known |
| bridge: bind, token, loopback document | crust | bind **0.11 ms**, RTT 0.119 ms median; deferral saves nothing measurable | `src/bridge/server.ts:4`; `10-startup-bare.md:72-76` | known |
| WKWebView init + WebKit service start | crust | **243 ms** `loadHTMLString` incl. WebKit service start (bare floor) | `window-create.ts:86-90,171`; `10-startup-bare.md:29` | known |
| document parse, injected scripts, page mount, first rAF | crust | **172 ms** parse to first rAF; 7,230 injected bytes only a noisy +76 ms | `10-startup-bare.md:30,58-61`; `15-startup-shipped.md` (`run returned -> report` 155 ms) | known |
| native shim compile or dlopen | crust | TinyCC 21.5 ms (dev checkout only); dlopen 3.26 cold, 0.56-0.62 warm | `17-startup-objective.md` section 4 | known |
| crash guard spawn | crust | 2.90 ms whole call, 0 on the first-frame path | `34-four-milliseconds.md` | known |

## 2. Totals, as published on each side

| Reading | Rune | crust |
|---|---|---|
| content on screen, cold shader cache | **312 ms** (599 before prewarm + metallib) | - |
| window on screen, cold cache | 277 ms (422 before) | - |
| content on screen, warm cache | 299 ms (466 before) | - |
| `Renderer::new` alone | 85 ms cold / 0.6 ms warm (232 / 3.4 before) | - |
| shipped app, process start to first frame | - | **358.6 ms** (`15-startup-shipped.md`), 335-348 ms in budget runs (`17-startup-objective.md`) |
| bare floor | - | 536-568 ms in the old probe; 319-325 ms primed in the budget runs |
| overhead over floor | - | 15.4-27.0 ms p50 across twelve readings, objective 10 ms |
| bare Metal window, no framework | - | 231 ms exec to present at load 16.56 (Lane B `results.json`, `present` row) |

The two Rune anchors are not the same clock: Rune's page says "after `open` on an Apple silicon
Mac" (`site/src/pages.tsx:535`), unspecified load; crust's are exec to first frame. Treat the
rows as the same order of magnitude, not as a matched pair.

## 3. The biggest unknowns only a running spike can answer

1. **What Rune's 312 ms is made of.** Rune publishes totals and one component (`Renderer::new`,
   85 ms). No break down of exec-to-main, window, device, font, tree and present exists, and its
   own research lists exactly those stamps as not yet taken (`research/13-research-latency-startup.md:51,61`).
   Without them nobody can say whether an AppKit-level crust rewrite lands at 250 or 300 ms.
   The spike: stamp `main`, post-window, post-device, post-font, first-present in a Rune hello
   world, plus the same stamps in a crust-shaped Swift shell.
2. **What the font stack costs before first paint.** Rune mmaps six system font files, one of
   them 192 MB, and parses tables plus the font-directory walk on the window-creation path
   (`text/system_fonts.rs:366-386`), yet publishes no number. It could be 10 ms or 60 ms, and it
   is paid by any GPU-native crust that ships real text. The spike: time `TextSystem::new` cold,
   warm, and with the emoji file excluded.
3. **Whether crust's own 15-27 ms overhead survives the rewrite.** That overhead is bridge,
   window bookkeeping, crash guard, pump and page-side boot. A native renderer deletes the page
   and bridge halves and adds renderer/tree/text halves; nothing today says which sum is smaller,
   and the 10 ms objective is defined on this number, not on the absolute total.

## 4. Verdict

A GPU-native crust plausibly lands in the 200-330 ms band on this machine, against crust's
358 ms shipped and 335-348 ms in budget runs, so the realistic gain is tens of milliseconds, not
an order of magnitude, and nowhere near 10 ms. The trade is the WebKit floor (112 ms window + 243
ms WebKit service start + 172 ms document to rAF) for a GPU-and-font floor (77 ms device, 85 ms
cold pipeline, unpublished font and tree cost) that is smaller and far less variable. The 10 ms
objective is crust's overhead over the floor; a native renderer replaces the floor rather than
shrinking the overhead, so it neither meets nor breaks that budget on its own.

## 5. What contradicts "GPU-native startup is inherently fast"

- **"Rune runs wasmtime" is false.** No wasm engine on desktop at all (section 0). The stack a
  rewrite would copy is native Rust plus wgpu plus AppKit.
- **Rune's own biggest published startup item is shader work, not the window**: 232 ms to 85 ms
  for `Renderer::new` on a cold cache, the change that took content-on-screen from 599 to 312 ms
  (`site/src/pages.tsx:594-601,882-896`). A GPU renderer's floor is largely driver and compiler
  work crust never pays today.
- **Lane B's own JSON contradicts its verdict line.** The page says a bare Metal window presents
  in "tens of milliseconds"; `scripts/perf/gpu/metal/results.json` at load 14.4-16.6 records
  `execToPresentMs` p50 231 ms for the `present` row and 216 ms for `pipeline`, with
  `mainToWindowMs` 196-202 ms - the window, not the GPU, dominated. Only the `device` row is
  smaller (94.6 ms). At that load the measured GPU-native window is in Rune's and crust's band.
- **Rune's own research records GPUI's walls**: 78.8 MB RSS for one idle window, 11-18 ms cold
  glyph stalls, 6.93 ms eager versus 0.08 ms deferred spawn, and both production apps it studied
  replaced GPUI windows with native AppKit/Metal because the framework could not do the job
  (`research/01-gpui-zed-warp.md:202-221,320-331`).
- **Rune itself targets ~100 ms, not 10.** Its launch instrument warns when the app's own share
  passes 100 ms and deliberately excludes Rune's window and GPU time from that budget
  (`tooling/perf_warn/launch.rs:1-14,121-139`).
