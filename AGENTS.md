# crust

Contributor guide for the gate, generated files, platform traps and release rules. Install paths, API explanations and measurements live in the docs site under `site/app/docs`; the design reasoning is at `site/app/docs/design/page.mdx`.

## Product goal

- **An app author writes minimal code and one small test interface, and every good feature is built in and on by default**: focus restore, activation safety and clean teardown work with no config. A doc that tells the reader to set a key for safe behaviour, or to hand-restore focus or hand-clean up, is a product defect rather than a doc style choice.
- **Judge docs, examples and tests against that goal, not a feature checklist**: the measure is the smallest complete example a new reader can run. Every config key it needs is a key that should have had a safe default.
- **Every run captures its own evidence automatically**: console output, app logs, bridge traffic, stderr and artifacts land in one directory per run with no user code and no flag. A manual `console.log` is a diagnostic the test did not ask for and usually forgets.
- **The test surface is capability-driven, not fixed-name-driven**: a declarative capture plan, layout as data, content-pixel capture with colour and differing stats, sha256, a read-only frontmost token with an assert-unchanged form, app pids and a deep-link delivery event. Rename, merge, move or add freely; the capability is the requirement.
- **Judge a proposed API by what it removes from an app**, not by whether it matches an existing proposal. One app's harness carried about 6,800 lines plus 3,600 lines testing it around 1,917 assertions; `testing.layout` exists so an app stops shipping a geometry seam and a dump script.

## Generated files

- **Every file crust writes for a user is code they will copy**: templates, `examples/hello` and the first sample on each docs page. Every object literal with two or more properties is expanded one property per line, including nested literals, array elements and JSX `style` objects, and a line is 100 characters or fewer.
- **A comment earns its line only by naming a failure a reader would otherwise hit**, such as a capability grant turning the bridge deny-by-default or a wrapped page's script order. Delete a header naming the file, a JSDoc repeating a function name, or a reference to a document that does not ship.
- **Fix a habit where it appears, not only in `templates/`**: the same slop showed up in `examples/hello`, `templates/wrap/public` and the `start/*` samples. A report that finds it in one place is a reason to sweep the others in the same pass.

## Collaboration and releases

- **When delegating with subagents, keep at least three in flight** unless the provider is unavailable or files genuinely overlap; serialise work that cannot run beside another change.
- **One writer per file.** Give parallel work disjoint file sets; two writers on one file silently lose one change.
- **A delegated worker pushes and reports the PR number; the coordinator runs CI and PR watches.** A worker should not leave a CI watch holding a shell after it reports.
- **Check the branch before editing and again before committing** (`git branch --show-current`, `git status`, `git log -1`). A checkout can sit on another branch, and a gate run then tests the wrong tree.
- **Push a named branch, never `HEAD:main`.** Re-read `git branch --show-current` and `git log -1` immediately before pushing. Check a push command's own exit code rather than piping it through another command.
- **Never switch branches while a gate runs** in the same worktree; the tree mutates mid-run and the gate can report a regression on a commit that passed.
- **Never mint a version with no content**: a tag ships a change. When parallel work lands several roadmap items under one version, retire missing number rather than faking empty releases.
- **Every release reads every doc file against the code, not just a version bump**: README, CHANGELOG, AGENTS, `site/public/SKILL.md` and every page under `site/app/docs`, plus each new command, config key and app-facing API. Stale claims outlive releases that only bump pins.
- **`scripts/release.ts` never writes `CHANGELOG.md`**, so add the version section in the same change as the tag, one bullet per user-visible change, naming the symptom and what changed rather than the PR number.
- **Before cutting a tag, dispatch every tag-only workflow against the candidate commit and wait green**: PR CI does not run tag-gated proofs, so stale assertions can pass merge and fail the tag, forcing a wasted patch release.
- **Set the release title on the publish path, not only at creation**: a rerun can skip release creation, so `publish verified release` passes `--title` itself.
- **`skill:check` proves only the command table**, so a new entry point, export or config key needs an actual read of `site/public/SKILL.md` and its guide by the change author. The checker cannot see prose, and a missing import path is exactly what a consuming app hits first; check the new symbol in both.
- **The log redactor matches field names, so an over-broad pattern silently deletes data**: a field named `keys` once shipped as `[redacted]` and an app renamed it to `shape` to get its array back. Keep the pattern curated to secret names and suffixes so `keys`, `key` and `publicKey` survive.
- **Docs-only changes may go straight to `main` when branch protection allows maintainers to fast-forward**: README, guide, SKILL and CHANGELOG edits need no PR when CI has nothing to test. A `site/` page still needs the site build and link check.

## The gate

`bun check` && `bun run lint` && `bun run test` && `bun run verify:package` && `bun run e2e` && `bun run check:lines`, plus `bun run site:build` and `bun run check:links` when you touch `site/`, and whichever e2e owns the path you touched:

- `bun run e2e:notes`, multi-file apps, `fs` against a real folder, the window title
- `bun run e2e:fullscreen`, the window collection behaviour and a real fullscreen transition
- `bun run e2e:single`, single-file mode
- `bun run e2e:dev:react`, a real Vite driven through `crust dev`
- `bun run e2e:window`, the `window` plugin
- `bun run e2e:dogear`, any plugin surface, the widest example
- `bun run e2e:preview`, the QuickLook panel, `hide()` and the `fs.scope` refusal
- `bun run e2e:browser`, the second WKWebView: capture, origins, `window.open`, capture denial
- `bun run e2e:notify`, `notification`; diagnostic rather than a gate step, because it needs a person to answer the permission prompt

A green gate is the only proof a landing is safe.

- **`verify:package` is a release gate**: it packs, installs and runs `crust --help`. `scripts/release/gate.ts` runs it before bump, tag or push.
- **Every file stays at or under 200 lines, tests and examples included**; `bun run check:lines` enforces it. Split by responsibility; never trim a comment that records a measured reason to reach the number.
- **A change that will not fit the cap is split into another file**, never dropped and never paid for by compressing unrelated comments; splitting is the documented remedy.
- **`check:parity` reads every table in the parity page as feature rows**, so keep status counts as bullets rather than a table.
- **Never run `bun fmt` without a path list here**: it rewrites every file it can reach, including other work in progress. Format only the files you changed.
- **A perf number measured while other builds run is not the app's cost**: record `sysctl -n vm.loadavg` and the `bun` process count before and after each run, and label a run over 2.0 as contaminated because load drift manufactures wins.
- **Check `ps -Ao pcpu,args -r | head` before any budget run, not only the load average**, because a leaked process can burn a CPU core and contaminate every reading while load average looks ordinary.
- **Interleave A/B perf arms and keep a same-flag-versus-itself control row**; sequential arms under drifting load invent a winner, and a delta smaller than the control spread is not a win.
- **An inactive probe window is occluded, so WebKit renders 0 fps**: `testing.activation: "none"` avoids focus theft and is wrong for frame measurement. Disable window occlusion detection in a dev-only probe scaffold, never as a shipped default, and fail the run when drawn frames are zero.
- **No shippable WKWebView flag moves crust frame time**, measured with `drawsBackground`, `wantsLayer`, `layerContentsRedrawPolicy`, `suppressesIncrementalRendering` and fresh process pools; attack main-thread work, not webview configuration.
- **The published package ships `src`, `templates` and `docs` only, so a `src/` import must never escape `src/`**: run `bun run verify:package` after adding CLI code, because typecheck and unit tests can pass while the installed artefact is broken.
- **A new plugin must be re-exported from a `src/plugins/barrel-*.ts`**, or no app can mount it. `verify:package` mounts plugins from the installed tarball.
- **`mock.module` must run before the module under test is imported**: a static import binds the real module first, so a race test silently exercises the real implementation. Dynamic-import the subject after `mock.module`.
- **A wall-clock deadline on a timer-driven run loop measures starvation, not a stall**: the macOS pump is a `setTimeout` chain, so measure pump progress (`pumpProgressMs`) instead or a loaded runner reports a good page as dead.
- **A fix merged after a tag is in no published artefact**: verify against the installed tag, not `main`, and cut a new version instead of assuming a merge reached users.
- **Two PRs green on their own base can land red**: merge `main` into a branch and re-run the gate before landing whenever another PR touched the same file.
- **A red `main` blocks every PR**, because each gate runs a merge ref that includes it. Repair `main` first in a one-commit fast-forward.
- **When a formatting sweep lands, keep the formatting edits**: reverting wipes other contributors' in-flight passes while a formatting-only diff costs nothing.
- **Every standalone compile uses `bun compile --trim`, never `bun build --compile`**: Bun 1.5 AOT is the compile standard and `--trim` strips unused Bun and Node APIs as well as the CLI.

## Traps

- `[[NSWindow alloc] init]` is not a valid initializer; use `initWithContentRect:…` with the rect built on the C stack.
- **`NSWindowCollectionBehaviorFullScreenAuxiliary` (256) disqualifies a window as fullscreen-primary**, so the green button becomes a zoom button that stops at the visible frame. `moveToActiveSpace | fullScreenPrimary` = 130 keeps launch-on-active-Space behaviour and the real button; `canJoinAllSpaces` contradicts `fullScreenPrimary` because a window on every Space has none to transition into.
- **A plugin factory that arms state another launch-path reader needs cannot be deferred**: `createWindowStatePlugin` is the only caller of `setFrameMemory`, and `app.run` reads it after the mount on a dev restart, so `window-state` stays eager.
- **Run the capability gate before resolving a handler**, because resolving builds a deferred plugin; gate-first keeps a refused call free and answers `forbidden`, never a build's `handler-error`.
- **A deferred plugin must build synchronously**: `lazyPlugin` builds with `require` because a handler returning a value must answer in the same turn; an async build would return a promise.
- **Never import `@/platform/darwin`'s index on an eager path**: the barrel re-exports every native module, so one import pulls the whole set.
- **`bun:test` rewrites `error.message` to a diff object after `toMatchObject({ message: expect.stringContaining(...) })`**: capture with `.catch` and assert `String(error.message)` or a later bridge response serialises `"message":{}`.
- A short ASCII `NSString` is a tagged pointer and cannot cross `bun:ffi`; objects stay in C.
- `-windowNumber` never clears after `-close`; liveness is `visible || miniaturized || appHidden`.
- Every `bun:ffi` declaration's arity must match its C prototype; `src/platform/darwin/arity.test.ts` fails the suite otherwise.
- AX visibility is gated on app activation, not on the window. AppKit lists only windows on the active Space, and `-[NSApplication activate]` is silently refused for a directly-exec'd process; `-activateIgnoringOtherApps:` is the call that lands.
- Never `free()` GLib memory in the Linux shim: Bun links mimalloc and exports its own `malloc`/`free`, so the shim's `free` resolves to Bun's allocator and handing it a GLib string faults. Resolve `g_free` and use that.
- WebKitGTK follows `load-failed` with `FINISHED`, so the shim keeps a failure sticky until the next `STARTED`. A refused connection never emits `load-failed`; it commits WebKit's error page and finishes, so only a real load error proves that path.
- A `WKURLSchemeHandler` cannot fetch its own scheme with `+[NSData dataWithContentsOfURL:]`; bytes must come from the rule. A `fetch` from the bridge origin needs `Access-Control-Allow-Origin`, and `<img>` is refused on a custom scheme while `<script src>` and `fetch` work.
- WebKitGTK's `EventSource` sends no `Origin` header on a same-origin GET, so an origin gate refusing a null `Origin` kills the whole event stream on Linux while POST invoke keeps working; the token is the credential and a cross-origin page always sends `Origin`.
- **A `bun:ffi` vtable call declared to return `shim_i64` reads an undefined top half of RAX when the method returns a 32-bit `HRESULT`**, so `< 0` can read `S_OK` as a failure. Declare `int` and widen only where stored.
- **`CoGetApartmentType` answers `0` STA, `1` MTA, `2` neutral, `3` main STA and `-1` not initialised**, so reading `1` as STA inverts the verdict.
- **Crash reports are in `~/Library/Logs/DiagnosticReports/<binary>-<date>.ips`** and system-wide ones under `/Library/Logs/DiagnosticReports`; read `signal` and `indication`. List with `ls -1 --sort=date` or `fd`; an `eza` alias reads `ls -1t` as `--time <FIELD>`.
- **Hardened runtime needs `com.apple.security.cs.allow-unsigned-executable-memory`, not just `allow-jit`**: TinyCC writes code into ordinary unsigned executable memory, so `--options runtime` without it produces an app that launches, creates no page and exits 0 with `SIGKILL (Code Signature Invalid), Invalid Page`. Fixed in `src/packaging/sign.ts`, asserted in `src/packaging/sign.test.ts`.
- **A template change moves the standalone gate's expected file counts**: `scripts/build-standalone.ts` pins how many files `crust init --next/--react/(none)` writes (the glob skips `.gitignore`, checked separately). Change the count in the same commit as the template.
- **A template capability names its commands, so a CI proof that patches in one must grant it**; otherwise the bridge refuses it deny-by-default.
- **A page `.catch` is invisible in a built app** because the log mirror is off unless `logging.console`; set `console: true` in a proof app so refusals print with their reason.
- **`bun test <dir>` matches a vendored path by substring**: `bun test scripts/windows` also runs a vendored test under `research/electrobun/repo/...`, so a subset run can read one fail while the gate is clean. Name the file, not the directory.
- **Never `open` a built bundle**: it routes through LaunchServices and raises Gatekeeper dialogs. Run `X.app/Contents/MacOS/<bin>` directly; that is the only launch path that reports exit 0.
- **After a probe that launches or activates a GUI app, restore focus to whichever app was frontmost before it started**, not necessarily your terminal. Capture it first with `osascript -e 'tell application "System Events" to get name of first process whose frontmost is true'` and restore that same app in a path that survives throws and assertions, falling back to your terminal only when capture failed.
- **Every crust launch activates**, because the accessibility fix sends `-activateIgnoringOtherApps:` when the app is not already active. Any harness that launches a built app must restore focus when the run ends.
- **`process.exit()` does not run a `finally`**, so a harness shaped `try { process.exit(await main()) }` never reaches cleanup. Use `let code … finally { await restoreFocus() }` and then `process.exit(code)`.
- **Announce anything that takes focus, moves a window or asks for a physical click**; the screen belongs to the person using it. A performed click reported by the person outranks a missing log line because instrumentation may predate the log file.
- **A focus-dependent test failure is probably another foreground app, not the code**: AppKit answers `AXWindows` only for a window on the active Space, so switching apps mid-run makes `accessibility.elementCount` refuse honestly. Reproduce with a deliberate switch before calling it a defect, and make harnesses independent of which app is frontmost.
- **`requestAnimationFrame` never fires on an occluded `WKWebView`**, so a ready signal built on it never arrives and a capture at its cap can be a pre-paint white bitmap. Two `setTimeout` hops do fire and every window state then photographs in roughly 150 to 190 ms; the rAF chain hid this behind a 1000 ms cap.
- **An offscreen window with the occlusion hold still reports `visibilityState: hidden`**, so rAF fires once while `setInterval` keeps ticking and a frame probe measures a stalled page while looking healthy. `-orderBack:` at negative coordinates starts the frame clock, with `isVisible` 1 and `occlusionState` 8194, sits below every window and activates nothing, so it costs no focus.
- **`SLSGetActiveSpace` answers for one display, so it can never pick a probe target**; comparing against that single id can measure a window visible on another display. Read every display from `SLSCopyManagedDisplaySpaces` and refuse any Space that appears as a current one, plus an on-screen guard that aborts when `CGWindowListCopyWindowInfo` lists the probe window. An on-screen check before a move is useless because a fresh window is always on a current Space.
- **A target Space must fail every display's own Current Space read**, and `pickTarget` returns only an id no display shows, preferring one holding no window.
- **The Space probe refuses before it measures, on two named guards**: no display may show the target, and `CGWindowListCopyWindowInfo` with optionOnScreenOnly must list zero probe windows; an unreadable answer refuses too.
- **The Space scaffold is `src/cli/perf/sls-native.{c,ts}` plus `sls-window.c`**, dlopened SkyLight with no SDK header. `SLSManagedDisplaySetCurrentSpace` is deliberately named in neither part so no probe built on it can take the screen.
- **A measurement probe window is created offscreen at negative coordinates and never calls `orderFrontRegardless`**: a visible but unactivated window at normal coordinates still covers other work. The occlusion hold plus `prime` makes `evaluate` complete on an offscreen window, so visibility is never needed.
- **A launch that can activate is allowed only with a proven restore**: capture the frontmost app before any activation and restore that same app in a path that survives a throw, assertion failure and timeout, proven with fake IO rather than assumed.
- **A test run never activates the process, whatever `activate` says**: `CRUST_TEST=1` forces `never`, and a child-process test captures the frontmost app around `platform.start()` and asserts it unchanged. The one exception is `scripts/butter-sweep`, which builds with `activate: "always"` and bypasses the guard with `NODE_ENV=production` because `AXWindows` needs the active Space; it restores the frontmost app in a `finally`, and `CRUST_SWEEP_ACTIVATE=0` turns activation off and skips the AX rows by name.
- **The full test suite may run locally**: it launches GUI children such as `scripts/butter-sweep.test.ts`. Never attribute a focus-dependent failure to the user; prove from the app's own activation state and the kill, wait, restore and verify ordering, then fix the harness.
- **The startup floor is not an empty app**: `bare_create` builds a WKWebView and paints an inline page, so a floor-to-app delta is never webview or launch cost.
- **`proc_pid_rusage` returns mach ticks, not nanoseconds**: convert with `mach_timebase_info` (125/3 on current hardware, 41.7 ns a tick) or a 400 ms child reads as 9.4 ms.
- **`CRUST_TEST=1` makes the two `app.activate policy` tests fail** because `outsideTestRun` clears only `NODE_ENV`; that failure is the environment, not the change.
- **A measurement that needs a quiet machine goes to CI, not a busy developer machine**: record load, use Actions runners, and cap a local budget run at `--runs 5` and about 28 windows instead of waiting for load to drop below 2.0.
- **A CI measurement reads as a shape, never a magnitude**: runners are slower and inflate paired deltas many times because contention multiplies crust's work. Use it to rank segments and take no millisecond figure from it.
- **A `pull_request` workflow never runs on a PR that conflicts with `main`**: with no merge ref there is nothing to test, so a conflicted PR looks like a CI outage. Prove the workflow with a fresh probe branch cut from `main`.
- **Check the whole repository run list before saying CI produced nothing**: pushes to `main` run the gate while a conflicted PR runs nothing, so a branch-scoped query reads as an outage that is not there.

## Demo apps

- **Bun's site is `bun.com`, never `bun.sh`**: `bun.sh` redirects to it, so an offline `crust wrap` of `bun.sh` logs a cross-origin hop and leaves every `https://bun.com/` asset out of the bundle. Wrap `https://bun.com` directly.

## Docs site (`site/`)

- **The UI is built on `@ui-sdk/react`**: read `site/node_modules/@ui-sdk/react/docs/llms.txt` first and only the component pages a change needs. It ships no styles, so every look comes from the site's own tokens in `site/app/globals.css`.
- **Every docs page carries the `jyz.land` backlink** from the root layout footer; a new subdomain without it is unfinished.

## Platform contract

- **A page loads from the bridge URL**, `http://127.0.0.1:<port>/`, navigated by the platform's own call (darwin `-loadRequest:`); no platform registers a custom scheme to serve a page.
- **`crust://` is never the framework's**: `urlScheme` is optional app config with no default, so a page-serving scheme would collide with an app's own deep links.
- **A new platform implements `Platform` and nothing more**, five methods; inventing a page-serving scheme is the defect that put `crust://` in two layers at once.
- **An adapter contract added in `src/plugins/**` is inert until every `src/platform/**` adapter calls it**: land the native caller in the same wave or the boundary is prose.
