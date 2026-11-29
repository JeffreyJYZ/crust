# Windows: does the prebuilt-shim migration apply?

**Answer: yes — Windows has a C shim, compiled at launch by `bun:ffi` `cc()` with TinyCC, exactly the
path the contract wants to replace.** It is not "no shim, nothing to do". The shim lives under
`src/platform/windows/shim/` (not `win32/`), and the contract's artefact table omits Windows today.

## Evidence

| # | Question | Finding | file:line |
|---|---|---|---|
| 1 | C shim or plain `bun:ffi` against system DLLs? | There is a C shim: 41 `.c` parts assembled into one translation unit, ordered load-bearingly. Not a stand-alone `bun:ffi` binding against DLLs. | `src/platform/windows/shim-source.ts:1-8`, `:68`; `src/platform/windows/shim/10_prelude.c:1-9` |
| 1a | How DLLs are reached | The shim declares Win32 exports by hand as function pointers and binds them with `LoadLibraryA`/`GetProcAddress`: kernel32, user32, ole32, shell32, ntdll. `bun:ffi`'s `dlopen` is used only by the preflight symbol probe; `WebView2Loader.dll` is checked on disk in TS but loaded from C. | `src/platform/windows/shim/12_win32.c:1-6`, `:34-107`; `src/platform/windows/shim/32_env.c:28-32`; `src/platform/windows/backend-default.ts:18-22`, `:44-54` |
| 2 | `cc()` at launch? | Yes. Backend `load` is `compile`, `compile` calls `cc()`, and startup calls `backend.load()` before any window. Migration applies verbatim. | `src/platform/windows/backend-default.ts:68`; `src/platform/windows/ffi.ts:80-83`; `src/platform/windows/startup.ts:20-23` |
| 3 | What ships today / need for a `.dll`? | Flat `.exe`: only macOS bundles; Bun appends `.exe`; release assets are named `.exe`. No DLL ships today because the shim is compiled at launch. A prebuilt shim would need a `.dll` beside the `.exe` — `win32`'s `LoadLibrary` wants `.dll`, and the existing beside-executable lookaside is `dirname(process.execPath)`. | `src/packaging/app.ts:15-21`; `src/packaging/build.ts:106-112`, `:141-148`; `scripts/release/targets.ts:16-28`; `src/packaging/extension-tools.ts:19-25`; `src/platform/windows/backend-default.ts:20-21` |
| 4 | Deliberate design or gap? | Deliberate, but only for the *runtime binding*: comments say `cc()` links nothing because TinyCC's PE import thunk jumped to `0xFFFFFFFFFFFFFFFF` on Windows x64, so every entry point is a self-resolved pointer. No comment explains the absence of a prebuilt DLL — none has ever existed. | `src/platform/windows/ffi.ts:6-10`; `src/platform/windows/shim/10_prelude.c:7-9`; `src/platform/windows/shim/12_win32.c:2-9`; `src/platform/windows/shim-source.ts:5-7` |

Quoted design rationale: "`cc()` links nothing. Every Win32 and WebView2 entry point is a pointer
`12_win32.c` resolves at runtime, because TinyCC's PE import thunk for a DLL jumped to
`0xFFFFFFFFFFFFFFFF` on the first call on Windows x64 (2026-11-16)" — `src/platform/windows/ffi.ts:6-8`.

## Contract meaning

Windows must get its own prebuilt artefact (a `.dll` beside the flat `.exe`, with a beside-executable
lookup branch) added to `00-contract.md:8-13` and `:24-29`; the TinyCC fallback stays mandatory because
store/global installs still compile at launch (`00-contract.md:37-38`).
