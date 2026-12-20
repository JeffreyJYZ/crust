# crust

Agent workflow, the gate and the traps that cost a crash. Install paths, API explanations and
measurements live in the docs site under `site/app/docs`; the design reasoning is at `site/app/docs/design/page.mdx`.

## Product goal

- **A user writes minimal code and one small test interface, and every good feature is built in and on by default** (owner, 2026-12-12): focus restore, activation safety and clean teardown work with no config, so a doc that tells the reader to set a key for safe behaviour, or to hand-restore focus or hand-clean up, is a defect in the product rather than a doc style choice.
- **Judge docs, examples and tests against that path, not against a feature checklist**: the measure is the smallest complete example a new reader can run, and every config key it needs is a key that should have had a safe default.
- **Every run captures its own evidence automatically** (owner, 2026-12-12): console output, the app log, bridge traffic, stderr and artifacts land in one directory per run with no user code and no flag, because a manual `console.log` is a diagnostic the test did not ask for and usually forgets.
- **The test surface is wanted as capability, not as fixed names** (2026-12-12, suggestions from the perch session rather than the owner): a declarative capture plan, layout as data, content-pixel capture with colour and differing stats, sha256, a read-only frontmost token with an assert-unchanged form, app pids, and a deep-link delivery event. Rename, merge, move or add freely; the capability is the requirement.
- **Judge a proposed API by what it removes from an app**, not by whether it matches the suggestion: the perch list exists because about 6,800 harness lines plus 3,600 lines testing the harness sat around 1,917 assertion lines, and `testing.layout` exists so an app stops shipping a geometry seam and a dump script.

## Generated files

- **Every file crust writes for a user is code they will copy**: templates, `examples/hello`, and the first sample on each docs page. The style rule is the owner's (2026-12-13): every object literal with two or more properties is expanded one property per line, including nested literals, array elements and JSX `style` objects, and a line is 100 characters or fewer.
- **A comment earns its line only by naming a failure a reader would otherwise hit**, such as a capability grant turning the bridge deny-by-default or a wrapped page's script order; a header naming the file, a JSDoc repeating a function name, or a reference to a document that does not ship is deleted.
- **Fix the habit where it appears, not only in `templates/`**: the same slop was measured in `examples/hello`, in `templates/wrap/public`, and in the `start/*` samples, so a report that finds it in one place is a reason to sweep the others in the same pass.

## Lanes

- **Never fewer than 3 subagents in flight**, unless the provider is genuinely unavailable, the work
  partitions by directory, and one lane at a time serialises what could run beside it.
- **Every dispatch and every continue pins `opencode-go/subq-savant-1.4-free#max`** (owner, 2026-12-08, "nooo use savant"), the free Savant on the Go shelf with variants low/high/max; it supersedes `opencode/hy4-flash-free#high`, `opencode-go/beam-contributor#high` and `commandcode/deepseek/deepseek-v4.1-flash#high`, all of which stay provenance. When Savant itself refuses, the next move is the owner's call, never a sweep of the model list.
- **Every dispatch and every continue pins `open-design-tmp/deepseek-v4.1-flash#high`** (owner, 2026-12-12, "OD DS"), the OpenDesign Go shelf; it supersedes `opencode/muse-ember-1.1-free#max` and every free ref named before it, all of which stay provenance. Probed the same minute: `GET /v1/models` answers 200 with both `deepseek-v4.1-flash` and `-eco`.
- **An `insufficient_balance` answer from that shelf is the owner's call, never a sweep of the model list or a silent drop to a paid ref**: report it and stop, because a lane started on a dead wallet burns a turn and reads as the code's fault.
- **The free ref is `opencode/hy4-flash-free`, never the `opencode-go` prefix**, the Go shelf has no `-free` twin and `opencode-go/hy4-flash` bills $0.07/$0.281, while the Zen model list publishes it under `opencode/` (measured 2026-12-01).
- **The paid fallback when both free shelves are down is `opencode-go/hy4-flash#high`**, the owner chose it over waiting or the deepseek lane on 2026-12-01; it is $0.07/$0.281, about half deepseek, and the approval covers that ref only.
- **One writer per file.** Give lanes disjoint file sets; two agents on one file is how a merge
  silently keeps one of them.
- **Merging and tagging here need no permission**, the owner waived the approval step for crust on 2026-11-17, so land PRs and cut tags directly; a tag push is still one tag at a time.
- **A release auto-merges its own tap PR** (user, 2026-12-11): release authorises bump, tag and tap merge, because brew cannot see a version the formula still pins, and the release is not done until `brew upgrade` reports it.
- **Docs-only changes push straight to `main`, no PR**, a README, guide, SKILL or CHANGELOG edit is one commit and a push; reserve PRs for code that needs the gate, and skip the CI wait only when CI genuinely has nothing to do with the diff; README, CHANGELOG and AGENTS qualify, but a `site/` page does not because the gate builds it and checks its links; if protection refuses the push, land the PR rather than disabling protection.
- **The winget submission is withheld until the owner says otherwise** (2026-11-29), the validated manifests stay on branch `winget-manifest-0.2.23`, unsubmitted, and nobody opens a PR to `microsoft/winget-pkgs`, forks it or signs the CLA on his behalf without a fresh plain yes for that action.
- **A lane pushes and reports; the coordinator runs every CI and PR watch**, a lane that ends with "CI watch running in background" is still holding a shell and has not returned, so its brief says push, give the PR number, stop; a lane that runs `gh run watch` or `gh pr checks --watch` takes an entry even if I then tell it to stop, because the instruction was in the brief and the watch is the observable proof (user, 2026-12-11).
- **Before any `git push <remote> HEAD:main`, check `git branch --show-current` and `git log -1`** (2026-11-29: a push made while a lane checkout was on `fix/package-files-minimal` landed that branchs ungated commit on `main`, and a second time a stray commit sat on local `main` and diverged it), lanes switch this checkout under you, so push a named branch, never `HEAD`, and re-read both lines immediately before the push.
- **`git branch --show-current` before the first commit, not just `git status`**, this checkout sat on another session feature branch, so five commits stacked on it and every gate carried that branch three linux failures while real main was green (2026-12-01); rebase onto origin/main and re-measure before believing a red.
- **`echo rc=$?` after a pipe reports the pipe status, not the command**, `git push … | tail -2` printed a clean status for a rejected non-fast-forward and the branch never moved; run the push bare, or read its exit code first.
- **Never launch a gate and a `git checkout` in one worktree in the same turn**, the tree mutates mid-run, so the gate reports a regression on a commit that had just passed (2 type errors at 22ca937, 2026-12-01); finish the checkout, then gate.
- **After every release is published, refresh the installed skill with `skills update crust`**, `~/.agents/skills/crust` is a copy of `main` taken at install time, so straight after a release the copy still pins the previous tag; `--force` is not a flag on this CLI (`SKILLS_UNKNOWN_OPTION`), and the plain update picked up `0.2.38` when run right after its tag (measured 2026-12-04). Verify with `rg -n "v0\\.2\\.[0-9]" ~/.agents/skills/crust/SKILL.md` matching the tag you just cut.
- **The same refresh covers the two installed CLIs: `brew upgrade crust` and `bun add -g github:JeffreyJYZ/crust#<tag>`**, `~/.bun/bin` precedes `/opt/homebrew/bin`, so the Bun copy is what `crust` resolves to and brew updates a binary nobody invokes; update both and verify with `which -a crust` plus each path's own `--version`.
- **The trio is for crust's own release only**, an app that consumes a crust tag bumps `package.json` to `github:JeffreyJYZ/crust#vX.Y.Z`, runs `bun install` and confirms `node_modules/crust/package.json`; it never runs `skills update crust` or the global installs.
- **Never mint a version with no content**, a tag ships a change; when parallel lanes land several roadmap items under one version, the missing numbers are retired rather than faked with empty releases.
- **Every release reads every doc file against the code, not just a pin bump**, README, CHANGELOG, AGENTS, `site/public/SKILL.md` and every page under `site/app/docs`, each new command, config key and app-facing API; 0.2.6 shipped the framework log documented and `log.info` missing from the skill, and 0.2.40's README still said the shim compiles at launch with "no native build step" after prebuilt shims shipped, so a stale claim outlives every release that does not read it.
- **`scripts/release.ts` never writes `CHANGELOG.md`, so a tag ships with the file still on the previous version** (2026-11-25: `0.2.19` and `0.2.20` both shipped that way), add the version section in the same turn as the tag, one bullet per user-visible change, naming the symptom and what changed rather than the PR number.
- **The release title is set on the publish path, not only at creation**, `gh run rerun --failed` skips `create-release`, which is where the FAILED BUILD title was reset, so `0.2.40` published 12 verified assets under the name `crust v0.2.40 - FAILED BUILD` and the notification read as a failed build; `publish verified release` now passes `--title` itself (2026-12-05).
- **`skill:check` proves only the command table, so a new entry point, export or config key needs an actual read of `site/public/SKILL.md` and its guide, by the agent that changed it**, never a human-read checklist and never a claim, because the checker cannot see prose and a missing import path is exactly what a consuming app hits first; grep the new symbol in both and quote the line.
- **The log redactor matches field names, so an over-broad pattern silently deletes data**, a field named `keys` shipped as `[redacted]` and an app renamed it to `shape` to get its array back (perch-crust, 2026-11-20); the pattern is curated to secret names and their suffixes now, and `keys`/`key`/`publicKey` survive, because over-redaction costs the caller information nothing can recover.

## The gate

`bun check` && `bun run lint` && `bun run test` && `bun run verify:package` && `bun run e2e` && `bun run check:lines`,
plus `bun run site:build` and `bun run check:links` when you touch `site/`, and whichever e2e owns
the path you touched:

- `bun run e2e:notes`, multi-file apps, `fs` against a real folder, the window title
- `bun run e2e:fullscreen`, the window's collection behaviour and a real fullscreen transition
- `bun run e2e:single`, single-file mode
- `bun run e2e:dev:react`, a real Vite driven through `crust dev`
- `bun run e2e:window`, the `window` plugin
- `bun run e2e:dogear`, any plugin surface, the widest example
- `bun run e2e:preview`, the QuickLook panel, `hide()`, and the `fs.scope` refusal
- `bun run e2e:browser`, the second WKWebView: capture, origins, `window.open`, capture denial
- `bun run e2e:notify`, `notification`; diagnostic rather than a gate step, because it needs a
  person to answer the permission prompt

A green gate is the only proof a landing is safe.

- **`verify:package` is a release gate**, it packs, installs and runs `crust --help`; 0.2.14 passed
  `check`, `test` and `skill:check`, shipped a CLI that could not load, and was caught by CI only
  after the tag. `scripts/release/gate.ts` runs it before bump, tag or push.
- **Every file stays at or under 200 lines, tests and examples included**, `bun run check:lines` is
  the measurement, so an oversized file fails the gate instead of relying on memory. Split by
  responsibility; never trim a comment that records a measured reason to reach the number.
- **A change that will not fit the cap is split into another file, never dropped and never paid for by compressing unrelated comments** (user, 2026-12-10): reverting a fix because a file sat at 200 lines is the defect, since splitting is the documented remedy.
- **`check:parity` reads every `| … |` table in the parity page as feature rows**, a status-count
  table made it report 48 rows and list `status, same, via Bun` as unlisted features; keep counts as
  bullets (2026-11-16).
- **Never run `bun fmt` without a path list here**, it rewrites every file it can reach, including
  lanes' in-flight work, and a tree-wide sweep has already reformatted ~135 files at once; format the
  files you changed, or wait for the lanes to land (2026-11-16).
- **A perf number measured while sibling lanes build is not the app's cost**, record `sysctl -n vm.loadavg` and the `bun` process count before and after each run, and label any run over 2.0 `contaminated`, because load drift manufactures wins that then get attributed to the change.
- **Check `ps -Ao pcpu,args -r | head` before any budget run, not only the load average**, because a lane's leaked `rg -P` over the 3 GB `opencode.db` burned one core at 96 percent for 1 h 52 m and made every reading in that window contaminated while the load average looked ordinary.
- **Interleave A/B perf arms and keep a same-flag-vs-itself control row**, sequential-then-sequential under drifting load invents a winner, and a delta smaller than that control row's spread is not a win.
- **An inactive probe window is occluded, so WebKit renders 0 fps**, `testing.activation: "none"` is the right way to avoid focus theft and the wrong way to measure frames; disable window occlusion detection in the probe scaffold (dev-only, never a shipped default), and fail the run when the drawn frame count is zero.
- **No shippable WKWebView flag moves crust frame time**, measured 21-24 ms p50 / 26 ms p95 with `drawsBackground`, `wantsLayer`, `layerContentsRedrawPolicy`, `suppressesIncrementalRendering` and a fresh process pool each varied, so attack work on the main thread, not webview configuration.
- **The published package ships `src`, `templates` and `docs` only, so a `src/` import must never escape `src/`**, `src/cli/perf` imported `scripts/perf/**` and the red was `Cannot find module '../../../scripts/perf/conditions.ts'` from an installed consumer; run `bun run verify:package` after adding CLI code, because typecheck and the suite both stayed green while the artefact was broken.
- **A new plugin must be re-exported from a `src/plugins/barrel-*.ts`, or no app can mount it**, `perf` shipped with a collector, an overlay and a CLI while `crust/plugin` answered `createPerfPlugin: undefined`, because tests import `./perf` directly and never notice; `verify:package` now mounts it from the installed tarball.
- **`mock.module` must run before the module under test is imported**, a static import binds the real module first, so the hook never fires and a race test silently exercises the real `realpath`; dynamic-import the subject after `mock.module` or the TOCTOU test proves nothing (2026-11-25, fs scope).
- **A wall-clock deadline on a timer-driven run loop measures starvation, not a stall**, the macOS pump is a `setTimeout` chain, so an eval budget in ms fires against a loop that never got a turn; measure it in pump progress (`pumpProgressMs`) or a loaded runner reports a good page as dead (2026-11-25, three CI reds).
- **A fix merged after a tag is in no published artefact**, 0.2.15 was cut from `cf902b1` while the barrel export of `createPerfPlugin` landed at `717fabf`, so two releases shipped a profiler no app could mount; verify against the installed tag (brew's `libexec`, or `bun add github:…#vX`) rather than `main`, and cut a new version instead of assuming the merge reached users.
- **Two PRs each green on their own base can land red**, `#205` and `#210` each added a `shim` key to one object literal on different lines, git kept both without a conflict, and `main` went red on TS1117, so merge `main` into a branch and re-run the gate before landing whenever another PR touched the same file.
- **A red `main` blocks every PR, because each gate runs the merge ref that includes it**, so the repair goes to `main` itself as a one-commit fast-forward, and the bot push succeeded twice today, once for a docs bullet and once for the one-line repair.
- **When a formatting sweep lands, keep the formatting edits, never revert**, reverting wiped two
  lanes' first passes at 15:39 on 2026-11-16, while a formatting-only diff costs nothing; a revert
  destroys real work, so keep it and carry on.

- **Every standalone compile uses `bun compile --trim`, never `bun build --compile`** (user, 2026-12-19): Bun 1.5 AOT is the compile standard and `--trim` strips unused Bun/Node APIs as well as the CLI, so every compile command carries `--trim`.

## Traps

- `[[NSWindow alloc] init]` is not a valid initializer, use `initWithContentRect:…` with the rect
  built on the C stack.
- **`NSWindowCollectionBehaviorFullScreenAuxiliary` (256) disqualifies a window as fullscreen-primary,
  so the green button becomes a zoom `+` that stops at the visible frame**, measured 923 pt fullscreen
  against 840 pt zoomed on a 956 pt display, which is why "the window got bigger" proves nothing.
  `moveToActiveSpace | fullScreenPrimary` = 130 is the pair that keeps the launch-on-active-Space
  behaviour and the real button; `canJoinAllSpaces` contradicts `fullScreenPrimary` because a window
  on every Space has none to transition into (2026-11-19).
- **A plugin factory that arms state another launch-path reader needs cannot be deferred**:
  `createWindowStatePlugin` is the only caller of `setFrameMemory`, and `app.run` reads it after the
  mount on a dev restart, so `window-state` stays eager (2026-12-09).
- **Run the capability gate before resolving a handler**: resolving builds a deferred plugin, so
  gate-first keeps a refused call free and answers `forbidden`, never a build's `handler-error`
  (2026-12-09).
- **A deferred plugin must build synchronously**: `lazyPlugin`'s build uses `require`, because a
  handler that returns a value has to answer in the same turn, and an async build would turn that
  return into a promise (2026-12-09).
- **Never import `@/platform/darwin`'s index on an eager path**: the barrel re-exports every native
  module, so one index import pulls the whole set; source mode measured 8 to 11 ms wall and 17 to
  24 ms CPU against 4.1 ms and 8.6 ms for `window-adapter` alone (2026-12-09).
- **`bun:test` rewrites `error.message` to a diff object after `toMatchObject({ message:
  expect.stringContaining(...) })`**: capture with `.catch` and assert `String(error.message)`
  instead, or a later bridge response serialises `"message":{}` (measured 2026-12-09).
- A short ASCII `NSString` is a tagged pointer and cannot cross `bun:ffi`; objects stay in C.
- `-windowNumber` never clears after `-close`; liveness is `visible || miniaturized || appHidden`.
- Every `bun:ffi` declaration's arity must match its C prototype, `src/platform/darwin/arity.test.ts`
  fails the suite otherwise.
- AX visibility is gated on app activation, not on the window, AppKit lists only windows on the active
  Space, and `-[NSApplication activate]` is silently refused for a directly-exec'd process, so its window
  is off screen and absent from `AXWindows` while `AXChildren` holds the menu bar alone;
  `-activateIgnoringOtherApps:` is the call that lands (measured 2026-11-16).
- Never `free()` GLib memory in the Linux shim, Bun links mimalloc and exports its own `malloc`/`free`,
  so the shim's `free` resolves to Bun's allocator and handing it a GLib string faults (measured at
  `0xA6D0`); resolve `g_free` and use that (2026-11-16).
- WebKitGTK follows `load-failed` with `FINISHED`, so the shim keeps a failure sticky until the next
  `STARTED`; a refused connection never emits `load-failed` at all, it commits WebKit's own error page
  and finishes, so only a real load error proves that path (2026-11-16).
- A `WKURLSchemeHandler` cannot fetch its own scheme with `+[NSData dataWithContentsOfURL:]`, that
  answers nil for a scheme it does not know, so the bytes must come from the rule; a `fetch` from the
  bridge origin also needs `Access-Control-Allow-Origin`, and `<img>` is refused on a custom scheme
  while `<script src>` and `fetch` work (measured 2026-11-16).
- WebKitGTK's `EventSource` sends **no `Origin` header** on a same-origin GET, so an origin gate that
  refuses a null `Origin` kills the whole event stream on Linux while the POST invoke path keeps
  working, the token is the credential, and a cross-origin page always sends `Origin` (measured
  2026-11-16).
- **A `bun:ffi` vtable call declared to return `shim_i64` reads an undefined top half of RAX when the method returns a 32-bit `HRESULT`**, `< 0` can then read `S_OK` as a failure, so declare `int` and widen only where stored (measured 2026-11-16).
- **`CoGetApartmentType` answers `0` STA, `1` MTA, `2` neutral, `3` main STA, `-1` not initialised**, `1` is MTA, so a probe reading it as STA inverts the verdict (2026-11-16).
- **Crash reports are in `~/Library/Logs/DiagnosticReports/<binary>-<date>.ips`** (system-wide ones
  under `/Library/Logs/DiagnosticReports`), read the `signal` and `indication` fields, and list with
  `ls -1 --sort=date`, never `ls -1t`, which eza reads as `--time <FIELD>` and errors into silence.
- **Hardened runtime needs `com.apple.security.cs.allow-unsigned-executable-memory`, not just
  `allow-jit`**, TinyCC writes code into ordinary unsigned executable memory, so `--options runtime`
  without it gives an app that launches, creates no page, prints nothing and exits 0 (the `.ips` says
  `SIGKILL (Code Signature Invalid)`, `Invalid Page`). Fixed in `src/packaging/sign.ts`, asserted in
  `src/packaging/sign.test.ts`.
- **A template change moves the standalone gate's expected file counts**, `scripts/build-standalone.ts`
  pins how many files `crust init --next/--react/(none)` writes (the glob skips `.gitignore`, which is
  checked separately). Adding the `/about` route took `--next` from 7 to 8 and left the macOS job red
  until the number was updated, so change the count in the same commit as the template.
- **A template capability names its commands, so a CI proof that patches in one must grant it**, `windows-arm-runtime` added a `viewport` command while the scaffold granted only `app:greet`, so the bridge refused it deny-by-default and the workflow stayed red on five tags (2026-11-20).
- **A page `.catch` is invisible in a built app**, the log mirror is off unless `logging.console`, so a refused invoke reads as silence and waits out whatever timeout the harness set; set `console: true` in a proof app so a refusal prints `forbidden` with its reason (2026-11-20).
- **`bun test <dir>` matches a vendored path by substring**, `bun test scripts/windows` also runs `research/electrobun/repo/package/scripts/windows-release-validation.test.mjs`, whose 5 s watchdog test fails here, so a subset run reads 1 fail while the gate is clean (2026-11-20); name the file, not the directory.
- **Never `open` a built bundle**, it routes through LaunchServices and raises Gatekeeper dialogs.
  Run `X.app/Contents/MacOS/<bin>` directly; that is the only launch path that reports exit 0.
- **After a probe that launches or activates a GUI app, hand focus back to whichever app was frontmost
  before it started, not necessarily Ghostty**, capture it first with
  `osascript -e 'tell application "System Events" to get name of first process whose frontmost is true'`
  and restore that same app, falling back to Ghostty only when the capture failed. The point is the
  human is never left looking at a test window; yanking them to a terminal they were not using is its
  own theft. Capture before touching the shell too: a screenshot taken after a command shows the
  terminal, not the app.
- **Every crust launch now activates**, because the accessibility fix sends `-activateIgnoringOtherApps:`
  when the app is not already active, so a probe steals focus where it used to steal nothing, and any
  harness that launches a built app must hand focus back when the run ends (2026-11-16).
- **`process.exit()` does not run a `finally`**, a harness tail shaped `try { process.exit(await main()) }`
  never reaches its cleanup, so the restore has to be `let code … finally { await restoreFocus() }`
  then `process.exit(code)` (measured 2026-11-16).
- **Say so before anything that takes focus, moves a window or asks for a physical click**, their
  screen is theirs. A performed click they reported outranks a missing log line, because
  instrumentation may predate the log file.
- **A focus-dependent test failure is probably the human, not the code**, AppKit
  answers `AXWindows` only for a window on the active Space, so switching apps mid-run makes
  `accessibility.elementCount` refuse honestly and the sweep look broken. The control is a deliberate
  switch: 3 s in passed, 0.4 s in failed. Reproduce that before calling it a defect, and make the
  harness independent of who is frontmost rather than tolerating a flaky local gate.

- **`requestAnimationFrame` never fires on an occluded `WKWebView`, so a ready signal built on it never arrives and a capture taken on its cap can be a pre-paint white bitmap**, two `setTimeout` hops do fire and every window state then photographs in 148 to 186 ms (measured 2026-12-05); the rAF chain had hidden this behind a 1000 ms cap and three wrong theories.
- **An offscreen window with the occlusion hold still reports `visibilityState: hidden`, so rAF fires once while `setInterval` keeps ticking and a frame probe measures a stalled page while looking healthy** (measured 2026-12-08); `-orderBack:` at negative coordinates is what starts the frame clock, `isVisible` 1 and `occlusionState` 8194, and it sits below every window and activates nothing, so it costs no focus.
- **`SLSGetActiveSpace` answers for ONE display, so it can never pick a probe's target**, 2781 and 2698 showed at once, and comparing against that single id measured a window the owner could see (2026-12-05, withdrawn run).
- **A target Space must fail every display's own `Current Space` read**, `SLSCopyManagedDisplaySpaces` carries one per display, and `pickTarget` only returns an id no display shows, preferring one holding no window.
- **The off-Space render verdict is proven, not withdrawn**, a re-run with the per-display rule and the on-screen guard gave `space=1`, `displayCurrent=[2698]` unchanged before and after, `onScreenListed: 0`, and a real 960x640 picture at 4 to 8 colours in 34 to 44 ms with no `prime` and no occlusion hold (2026-12-06); the earlier withdrawn run compared one machine-wide id and measured a window the other display was showing.
- **The Space probe refuses before it measures, on two named guards**, no display may show the target and `CGWindowListCopyWindowInfo` optionOnScreenOnly must list zero probe windows; an unreadable answer refuses too.
- **The Space scaffold is `src/cli/perf/sls-native.{c,ts}` plus `sls-window.c`**, dlopened SkyLight with no SDK header, and `SLSManagedDisplaySetCurrentSpace` is named in neither part on purpose so no probe built on it can take the screen.

- **A Space is "current" per display, so a probe comparing one id against `SLSGetActiveSpace` picked the other display's visible Space and measured a window the owner could see**, and the fix is to read every display from `SLSCopyManagedDisplaySpaces` and refuse any Space that appears as a current one, plus an on-screen guard that aborts when `CGWindowListCopyWindowInfo` lists the probe window (2026-12-05); an on-screen check before a move is useless because a fresh window is always on a current Space.

- **A measurement probe window is created offscreen at negative coordinates and never calls `orderFrontRegardless`** (2026-12-08: a scroll probe ordered a 900x640 window front at 60,60 and took the owner's focus twice, because "visible but not activated" still puts a window over his work); the occlusion hold plus `prime` is what makes `evaluate` complete on such a window, so visibility is never needed.
- **A launch that can activate is allowed only with a proven restore**, because a probe that takes the screen and leaves it is the defect and the owner accepts a second or two of windows when focus comes back (2026-12-09); capture the frontmost app before any activation and restore that same app in a path that survives a throw, an assertion failure and a timeout, proven with fake IO rather than assumed.
- **A test run never activates the process, whatever `activate` says** (2026-12-08: lanes working on `appkit.ts` made `bun test` start AppKit and take the owner's focus repeatedly): `CRUST_TEST=1` forces `never`, and a child-process test captures the frontmost app around `platform.start()` and asserts it unchanged, so the guard is a test rather than a promise. **The one exception was `scripts/butter-sweep`, which builds with `activate: "always"` and bypasses the guard with `NODE_ENV=production` because `AXWindows` needs the active Space**; activation there is on by default now, with the frontmost app captured before the spawn and restored after it in a `finally` that runs even on failure, and `CRUST_SWEEP_ACTIVATE=0` turns it off and skips the AX rows by name.
- **Butter sweep activation is on by default because the restore is proven**, capture the frontmost app before any activation and restore that same app in a `finally` around the whole spawn, so a throw, an assertion failure and a timeout all restore; `CRUST_SWEEP_ACTIVATE=0` is the opt out.
- **The full suite is allowed while the owner is at the machine** (user, 2026-12-11, superseding the 2026-12-08 narrow-gate rule): it launches GUI children such as `scripts/butter-sweep.test.ts`, and a focus-dependent failure is never attributed to him, because that blamed him for the probe's own activation; prove it from the app's own activation state and the kill, wait, restore, verify ordering, then fix the harness (user, 2026-12-11).
- **The startup floor is not an empty app**: `bare_create` builds a WKWebView and paints an inline page, so a floor-to-app delta is never webview or launch cost (2026-12-09).
- **`proc_pid_rusage` returns mach ticks, not nanoseconds**: convert with `mach_timebase_info` (125/3 here, 41.7 ns a tick) or a 400 ms child reads as 9.4 ms (2026-12-09).
- **`CRUST_TEST=1` makes the two `app.activate policy` tests fail** because `outsideTestRun` clears only `NODE_ENV`, so the failure is the env rather than the change (2026-12-09).
- **A measurement that needs a quiet machine goes to CI, not this Mac** (2026-12-09): Actions is free and its runners do not compete with his rustc, so dispatch and record the load instead of waiting; a 40-minute vigil never saw the one-minute load below 2.57 while an agent session ran, so the 2.0 gate is unreachable from inside one. A budget run opens about 50 windows, two arms times two launches times thirteen rounds, so a local run is capped at `--runs 5` and about 28 windows; that is a ceiling, never a reason to stop measuring (2026-12-09).
- **A CI measurement reads as a shape, never a magnitude** (2026-12-09): the runner is 4.9x slower and inflates the paired delta 9x (161 ms against 18 here) because contention multiplies crust's work, so use it to rank segments and take no millisecond figure from it.
- **A `pull_request` workflow never runs on a PR that conflicts with `main`** (2026-12-10): with no merge ref there is nothing to test, so the PR shows only Vercel and the branch looks like a CI outage; prove the workflow with a fresh probe branch cut from main.
- **Check the whole repo run list before saying CI produced nothing** (2026-12-10): pushes to main run the gate while a conflicted PR runs nothing, so a branch-scoped query reads as an outage that is not there.

## Demo apps

- **Bun's site is `bun.com`, never `bun.sh`**, `bun.sh` redirects to it, so an offline `crust wrap` of `bun.sh` logs a cross-origin hop and leaves every `https://bun.com/` asset out of the bundle; wrap `https://bun.com` directly (user, 2026-12-04).

## Docs site (`site/`)

- **The UI is built on `@ui-sdk/react`**, read `site/node_modules/@ui-sdk/react/docs/llms.txt` first
  and only the component pages a change needs; it ships no styles, so every look comes from the site's
  own tokens in `site/app/globals.css`.
- **Every page carries the `jyz.land` backlink** from the root layout footer; a new subdomain without
  it is unfinished.

## Platform contract

- **A page loads from the bridge URL**, `http://127.0.0.1:<port>/`, navigated by the platform's own
  call (darwin `-loadRequest:`); no platform registers a custom scheme to serve a page.
- **`crust://` is never the framework's**, `urlScheme` is optional app config with no default, so a
  page-serving scheme would collide with an app's own deep links.
- **A new platform implements `Platform` and nothing more**, five methods; inventing a page-serving
  scheme is the defect that put `crust://` in two layers at once (2026-11-16).
- **An adapter contract added in `src/plugins/**` is inert until every `src/platform/**` adapter calls it**, `onNavigate` shipped declared, built and consumed only by the fake, so `browser.origins` still gated entry only in every built app; land the native caller in the same wave or the boundary is prose (2026-11-21).
