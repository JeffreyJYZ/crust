# Branch verdicts, batch D

Scope: three branches compared against `origin/main` at `52c80f3d`, read only, in a worktree at
`~/dev/worktrees/crust/verify-d` cut from `origin/main` with `bun install` run. No app launched, no
e2e, no full suite. Nothing was deleted on any branch and nothing was pushed except this document.

Verdicts are decided by symbol and by running the branch file on a clean main tree, never by
filename alone. Each branch below has one to three files main lacks; the question for each is
whether it still applies, whether it passes, and whether main needs it.

## Verified on main before the per-branch reading

- `git rev-parse HEAD`: `52c80f3d82e2030d4c27d3f41096890ff452a72d`.
- `bun check`: no type errors in 1,844 files.
- `bun run check:lines`: pass, no file exceeds 200 lines under `src`, `scripts`, `examples`,
  `site`, `templates`.

The counts below rise to 1,847 when a branch adds files to `src/`, which is expected and only
changes the denominator.

## `perf/startup-dlsym`

What it adds: `src/platform/darwin/shim-lazy.test.ts`, 101 lines, a bun test over general lazy shim
binding. It calls `openShim(path, table, ["shim_startup"])` with a third `eager` list, expects the
names outside that list to bind on their first call, and reads their first-call cost through
`lazySymbolResolutions()`. Its last case iterates `SHIM_STARTUP_SYMBOLS` and asserts every name is a
function on a normal launch. The branch also modifies `shim-ffi.ts` (adds the `eager` argument and
`lazySymbolResolutions`) and `shim-instance.ts` (adds `SHIM_STARTUP_SYMBOLS`), but those two files
exist on main, so only the test is a file main lacks.

What main has: `src/platform/darwin/shim-ffi.ts` on main is a two-argument `openShim(path, symbols)`
that binds every symbol, and when the whole table fails it retries without the four optional
`shim_startup_*` probe marks and stubs them (`shim-ffi.ts:61-103`). That is the optional-marks
fallback that replaced general lazy binding, not general lazy binding. Main exports no
`lazySymbolResolutions` and no `SHIM_STARTUP_SYMBOLS`. The behaviour the test is graded on is
already covered by `src/platform/darwin/shim-loader-real.test.ts`: a missing symbol fails with its
path (line 86), and a library missing only the four marks loads with the marks answering their
gate-off values (lines 109-139).

Proof on the clean main tree with only the test copied in:

```
bun check   -> Found 5 errors in 1 file, checked 1,845 files
               2 x TS2305 (lazySymbolResolutions, SHIM_STARTUP_SYMBOLS not exported)
               3 x TS2554 (openShim expected 2 arguments, but got 3)
bun test src/platform/darwin/shim-lazy.test.ts
            -> 0 pass, 1 fail, 1 error
               SyntaxError: Export named 'lazySymbolResolutions' not found in
               .../src/platform/darwin/shim-ffi.ts
```

Verdict: does not apply, not mergeable. The test asserts an API main no longer has. The surviving
behaviour it describes is already tested on main, so there is nothing to land even as a test. Do not
land it.

## `unused/perf/baseline`

What it adds: the branch is 420 commits behind main and its `main...branch` stat is mostly the old
numbered shim layout that main later consolidated. The one file it carries that is not that old
layout is `scripts/perf/perf-native.c`, 66 lines: `perf_number_bool`, `perf_view`, `perf_has_sel`,
`perf_occlusion` (the private `_setWindowOcclusionDetectionEnabled:` send), `perf_occlusion_state`
and `perf_keep_awake` (the `NSProcessInfo` activity).

What main has: the same unit at `src/cli/perf/perf-native.c`, 66 lines, imported as text by
`src/cli/perf/perf-native.ts` (`import source from "./perf-native.c" with { type: "text" }`) and
compiled with `cc`. A byte diff of the branch file against main's is one line, the branch keeps an
em dash in the header comment where main wrote a comma. `scripts/perf/perf-native.ts` on main
re-exports `../../src/cli/perf/perf-native.ts`, so the `scripts/` C copy is not what any script
compiles. Nothing references `scripts/perf/perf-native.c`.

Proof:

```
diff -u <(git show origin/unused/perf/baseline:scripts/perf/perf-native.c) \
        src/cli/perf/perf-native.c
  -> one changed line: the header comment, em dash (branch) vs comma (main)

rg -n "perf-native\.c" scripts src
  -> src/cli/perf/perf-native.ts:1,6 only, its own ./perf-native.c

bun run check:lines   (with the copy in place)
  -> PASS, no file exceeds 200 lines
```

Verdict: superseded. It is an earlier copy of a unit main already ships canonically one level up in
`src/cli/perf/`. Landing it would add a second, unreferenced copy of the same C file. Not mergeable,
do not land.

## `wrap`

What it adds: three new files plus a multi-file feature.

- `src/cli/wrap-rewrite.ts` rewrites root-absolute and same-origin references to the `/site` bundle
  prefix at bundle time: `rewriteUrl`, `rewriteCss`, `rewriteHtml`, and a `srcset` splitter.
- `src/cli/wrap-rewrite.test.ts` bundles a fixture page and asserts the written HTML carries
  `href="/site/_assets/site.css"`.
- `src/plugins/browser-history.ts` adds `browser.back` and `browser.forward` as a plugin, with
  `backCommand`, `forwardCommand`, `HistoryDeps` and `Historied`, so an empty history is a typed
  `handler-error` rather than a silent success.

The branch also modifies `src/cli/wrap-bundle.ts` (calls `rewriteCss`/`rewriteHtml`),
`src/cli/wrap-refs.ts`, `src/plugins/browser.ts` (registers `back`/`forward`),
`src/plugins/browser-types.ts` (adds `back`/`forward` to `BrowserAdapter`), `src/plugins/browser-fake.ts`,
the three platform `browser.ts` adapters, the `templates/wrap/public/*` files, and adds an e2e
script. None of those are files main lacks, so they are not in scope here, but the three new files
cannot run without them.

What main has: `src/plugins/browser.ts` registers open, navigate, state, setBounds, update, close and
capture, and no back or forward. `BrowserAdapter` in `src/plugins/browser-types.ts` declares no back
or forward. No symbol named `browser-history`, `backCommand`, `forwardCommand` or `Historied` exists
anywhere in main. For the rewrite: `src/cli/wrap-bundle.ts` states in its header "Nothing is
rewritten, which is the whole design", and the bundler serves assets only under `public/site`
(`SITE_DIR = "public/site"`), so a source page's root-absolute `/app.js` maps to `public/app.js`,
which is absent. Main's only offline test (`src/cli/wrap-offline.test.ts`) uses relative refs
(`app.js`, `style.css`) on a page served at `/`, so it never exercises a root-absolute ref.

Proof on the clean main tree with the three files copied in:

```
bun check   -> Found 2 errors in 1 file, checked 1,847 files
               2 x TS2339 (Property 'back'/'forward' does not exist on type 'BrowserAdapter')
               in src/plugins/browser-history.ts:28,48

bun run check:lines   -> PASS

bun test src/cli/wrap-rewrite.test.ts
  -> 0 pass, 1 fail
     Expected: href="/site/_assets/site.css"
     Received: href="/_assets/site.css"   (main's bundlePage does not call rewriteHtml)
```

Verdict: real work main lacks, must not be deleted, but not mergeable as these three files alone.
Both behaviours are absent from main: main's browser plugin has no back/forward, and main's bundler
explicitly does not rewrite, so a wrapped source page using root-absolute refs would miss under
`/site/`. The three new files are inert without their supporting edits. `browser-history.ts` fails
`bun check` until `browser-types.ts`, `browser.ts` and the platform adapters add and implement
back/forward; `wrap-rewrite.ts` and its test need `wrap-bundle.ts` to call `rewriteHtml`/`rewriteCss`.

If the whole feature is taken, the files that land are the branch's full `A`/`M` set, not the three
in isolation:

- added: `src/cli/wrap-rewrite.ts`, `src/cli/wrap-rewrite.test.ts`,
  `src/plugins/browser-history.ts`, plus the branch's e2e and fixture scripts.
- modified: `src/cli/wrap-bundle.ts`, `src/cli/wrap-refs.ts`, `src/plugins/browser.ts`,
  `src/plugins/browser-types.ts`, `src/plugins/browser-fake.ts`, the darwin, linux and windows
  `browser.ts` adapters, and the `templates/wrap/public/*` files.

The three files on their own do not apply. Keep the branch for that full set; do not drop the
branch and do not land only the new files.

## Summary

| branch | main lacks | applies to main | passes | verdict |
| --- | --- | --- | --- | --- |
| `perf/startup-dlsym` | `shim-lazy.test.ts` | no | no | superseded by the optional-marks fallback; do not land |
| `unused/perf/baseline` | `perf-native.c` | n/a | check:lines only | earlier copy of `src/cli/perf/perf-native.c`; do not land |
| `wrap` | `wrap-rewrite.ts`, `wrap-rewrite.test.ts`, `browser-history.ts` | only with its supporting edits | no, standalone | real work main lacks; keep, land as the full feature, never the three files alone |
