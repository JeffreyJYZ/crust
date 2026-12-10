# Branch verdicts B: the inline document family and the paint wait

Checked against `main` at `554d69e1`. `origin/main` moved from `895f1d08` to `554d69e1`
while this ran, so the scratch worktree was cut at `554d69e1` and every apply and gate below
was measured on that commit.

Scratch tree: `~/dev/worktrees/crust/verify-b`, branch `verify/b`, cut from `origin/main`.
No app was launched, no e2e ran, and the full suite was not run.

## perf/startup-inline

Tip `44a217b0 perf(startup): load the first document inline on darwin`, 2026-12-08 23:13
+0800. Merge base with main is `97a7f3ef`.

### What the branch adds

- `src/bridge/server/document.ts`: `documentContent`, `documentResponse`, `documentRoute`,
  `inlineDocument`. `documentContent` returns the HTML and policy as one value, so the HTTP
  route can put the policy in a header and the inline load can put the same policy in meta
  tags. `inlineDocument` performs that meta-tag move.
- `src/platform/darwin/window-load.ts`: `loadWindow`. It tries
  `shim_webview_load_html(web, html, base)` first and falls back to `shim_webview_load`.
- `src/platform/darwin/shim/webview_load.c`: `shim_webview_load` and `shim_webview_load_html`.
  The HTML one builds an `NSString` and sends `loadHTMLString:baseURL:`.
- `BridgeTarget.documentFor` (`src/bridge/server/types.ts`) and the runtime wiring that puts
  it on the bridge target (`src/runtime.ts`), plus `window-create.ts` passing the document to
  `loadWindow`.

### What main already has

The document assembly, unchanged in substance:

- `src/bridge/server/assets.ts` `documentResponse` builds the HTML, the per-response nonce and
  the config, and `injectBootstrap` stamps the bootstrap.
- `src/bridge/server/handler.ts:85` calls `documentResponse`.
- `src/bridge/server/csp.ts` exports `stampInlineScripts` and `defaultCsp`.
- `BridgeTarget.mintPageToken` (minted on main after the branch base) already gives the first
  navigation a per-document token, which is the security half of this branch.

So `document.ts` is a module split of code main already runs, not new assembly.

### What main lacks

The inline transport itself. `rg 'loadHTMLString' src/` returns nothing on main,
`rg 'documentFor|InlineDocument' src/bridge/` returns nothing, and
`src/platform/darwin/window-create.ts:171` calls only `shim_webview_load(web, url)`. The branch
therefore does carry behaviour main lacks: serving the first document from a string instead of
a loopback request.

Main has already answered the question this behaviour exists to answer.
`docs/reviews/perf/18-startup-inline2.md` is titled "Startup inline document: rejected on
re-run" and states that no code from that branch is kept, with the first frame 42 ms slower at
p50 across 10 kept pairs, inline faster in 0 of 10. `docs/reviews/perf/15-startup-inline.md`
reached the same verdict earlier: "not a startup win".

### Applied to main

`git merge origin/perf/startup-inline` conflicts in two files:

- `src/bridge/server/types.ts`: main has `mintPageToken`, the branch has `documentFor`. Kept
  both.
- `src/platform/darwin/shim/webview.c`: the branch moves `shim_webview_load` out to
  `webview_load.c`, so main's copy of the function collides with the move.

With those two resolved by keeping both interface members and taking the branch's
`webview.c`:

- `bun check`: PASS, no type errors in 1,847 files.
- `bun run check:lines`: PASS.
- Targeted tests: `document-load`, `document-inline`, `document-single-request`, `handlers`,
  `window-create`, `content-world` give 37 pass, 0 fail. `document-load` alone gives 6 pass.
- `src/platform/darwin/wave4-ownership.test.ts` FAILS: `(fail) the browser load drops the URL
  text after the NSURL factory > one load releases one NSString`, because that test compiles
  only `["prelude.c", "webview.c"]` (`wave4-ownership.test.ts:155`) and the moved symbol now
  lives in `webview_load.c`, so the probe reports `implicit declaration of function
  'shim_webview_load'`.

Two further gaps, both on the branch, not in main:

- The branch's `webview_load.c` drops the three startup marks main's `webview.c` sets:
  `SHIM_MARK_LOAD_REQUEST_ENTERED`, `BUILT`, `ISSUED`. A straight merge would regress main's
  startup instrumentation.
- The move needs the test's shim part list updated. The branch does not update it.

**Verdict: not for landing. Superseded by `perf/startup-inline2`, which is the later branch,
and by main's recorded rejection. The branch does not apply cleanly and fails one test.**

## perf/startup-inline2

Tip `d1447acb docs(perf): rerun the inline document through probe-run`, 2026-12-09 13:27
+0800. Merge base with main is `d19433c1`.

### Later, and what each one carries

- inline2 is the later branch, by about 14 hours.
- Neither branch is an ancestor of the other (`git merge-base --is-ancestor` is false in both
  directions), so they are two lines cut from different bases, not a rebase chain.
- Every code path in the family is byte identical between the two: `document.ts`,
  `document-load.test.ts`, `window-load.ts`, `webview_load.c`, `window-create.ts`,
  `app-windows.ts` all diff empty. The one code difference in the whole `src/` set is
  `src/runtime.ts`, where each branch makes the same one-line `documentFor` change and inline
  alone keeps a comment above it.
- Unique to inline2: `scripts/perf/startup-format.ts` gains `pageMarks`, the page anchors gain
  `docServedAt` and `framesDrawn`, and the sample record gains `shim: shimOrigin()`. It also
  carries `docs/reviews/perf/startup/startup-inline2r-keep-platform/summary.json`.
- Unique to inline: its own A/B sample files (`startup-inline-ab-http-*`,
  `startup-inline-ab-inline-*`), `docs/reviews/perf/15-startup-inline.md`, and that one
  comment. Nothing unique in code.

So inline2 supersedes inline. inline carries nothing behaviourally that inline2 does not.

### Applied to main

Same two code conflicts as inline, plus an add/add conflict on
`docs/reviews/perf/18-startup-inline2.md`, because main already holds the landed record at that
path. With the same resolution and the doc taken from main:

- `bun check`: PASS, no type errors in 1,847 files.
- `bun run check:lines`: PASS.
- Targeted tests: 31 pass, 0 fail across `document-load`, `document-inline`,
  `document-single-request`, `window-create`, `content-world`, `mountable`.
- `wave4-ownership.test.ts`: same single failure as inline, same cause.

**Verdict: not for landing. Main's own record at `docs/reviews/perf/18-startup-inline2.md`
names this branch and rejects it; the branch's code still conflicts and still breaks the
shim-split test.**

## perf/startup-postpaint

Tip `a31ad368` (a merge of `perf/startup-pump`), merge base with main is `152a8f2d`.

### What the branch adds

- `src/app-launch.ts`: `installLaunchDeepLink`, `beginLaunch`, `mountAfterFirstPaint`. The new
  step is `mountAfterFirstPaint`, which waits for the pump's first painted tick, then runs the
  deferred mounts, then emits `ready`.
- `src/platform/darwin/pump.ts` `onFirstPaint`, `Platform.afterFirstPaint` in
  `src/app-types.ts`, and `DarwinPlatform.afterFirstPaint` in
  `src/platform/darwin/platform.ts`.
- `src/app-loop.ts` `pumpForFirstPaint`.

### What main already has

The load-bearing part of the launch order. Main's `src/app-loop.ts:157` `beginLaunch` starts
the pump before the first window exists, and `App.run` still runs every mount before `ready`
(`src/app.ts`). Main's decision record, `docs/reviews/perf/16-startup-postpaint.md`, states
that PR #202 is merged (`ad593082`) for exactly this, and that the branch measured here only
added the paint wait on top of it.

Main also has a different mechanism for the same accounting: `Pump.releaseFirstTick`,
`bootTicksLeft` and `bootExpiredBeforePaint` in `src/platform/darwin/pump.ts`, with the comment
"The pump gets no first-frame report, so the caller sets exhaustion against its own first-frame
mark". Main therefore does not report paint at all; it budgets ticks.

### What main lacks

`afterFirstPaint`, `onFirstPaint`, `pumpForFirstPaint` and `mountAfterFirstPaint` do not exist
on main. So the branch's unique content is the paint wait, and main's own record rejected it:
"The paint wait is not kept. It is an unmeasured guarantee ... no paired run shows an evidenced
benefit. The code stays on `perf/startup-postpaint` and #209 closes; #202 is contained there
and already on main."

### Applied to main

Seven conflicts:

- `src/app.ts`: main now imports `beginLaunch` from `app-loop.ts` and runs mounts through
  `joinMount(runMounts(...))`; the branch moves both to `app-launch.ts`.
- `src/platform/darwin/pump.ts`: main's boot budget against the branch's paint hook, in the
  interface and in the tick body.
- `src/app-mount.test.ts`: main's plugin sink tests against the branch's mount tests.
- `src/platform/darwin/pump-exit.test.ts`: add/add, because main added the same test after the
  base.
- `scripts/perf/startup-format.ts`, `scripts/perf/fixtures/startup-app/public/index.html`, and
  an add/add on `docs/reviews/perf/16-startup-postpaint.md`.

These are semantic, not textual. A straight merge leaves two `beginLaunch` implementations,
one in `app-loop.ts` calling a deep-link helper the branch deleted from that file and one in
`app-launch.ts`. With a minimal resolution (keep both pump mechanisms, keep main's boot marks,
delete the duplicate `beginLaunch` from `app-loop.ts`):

- `bun check`: PASS, no type errors in 1,847 files.
- Targeted tests: `app-launch`, `pump-first-paint`, `pump-cadence`, `app-mount` give 18 pass,
  0 fail; `app.test` gives 5 pass.
- `bun run check:lines`: FAIL. `src/platform/darwin/platform.ts` is 206 lines against main's
  200, so the branch's six new lines overflow a file already at the cap. `pump.ts` measures 228
  lines on the merged resolution (branch alone 137, main 199), because keeping both mechanisms
  from main and the branch adds up.
- `pump-exit.test.ts` was not run: it spawns a child process that starts AppKit, and the brief
  for this review forbids launching an app.

**Verdict: superseded. Main already does the part that measured (`beginLaunch` from #202), the
paint wait is the only unique part and main's record rejects it, and the branch does not pass
the line gate on today's main.**

## Summary

| branch | main already does it? | unique content | proving file and symbol |
| --- | --- | --- | --- |
| `perf/startup-inline` | No, the inline transport is absent; main has only `documentResponse` over HTTP | `loadHTMLString` first load | `src/platform/darwin/window-load.ts` `loadWindow`, `src/platform/darwin/shim/webview_load.c` `shim_webview_load_html` |
| `perf/startup-inline2` | No, same | Same code as inline, plus `pageMarks` instrumentation | `src/bridge/server/document.ts` `inlineDocument`, `scripts/perf/startup-format.ts` `pageMarks` |
| `perf/startup-postpaint` | Yes for the launch pump (`app-loop.ts` `beginLaunch`); no for the paint wait | `mountAfterFirstPaint` | `src/app-launch.ts` `mountAfterFirstPaint`, `src/platform/darwin/pump.ts` `onFirstPaint` |

None of the three should land as it stands. The inline family is answered by
`docs/reviews/perf/18-startup-inline2.md`, and the paint wait by
`docs/reviews/perf/16-startup-postpaint.md`. Where the verdict turns on "does main already do
this", the answer differs: main has the document assembly but not the inline transport, and
main has the launch pump but not the paint wait.
