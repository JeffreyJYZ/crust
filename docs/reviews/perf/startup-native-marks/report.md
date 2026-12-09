# Startup native marks

Objective: get crust's own startup under 10 ms. The primed budget reading at the
base of this branch is 15.38 ms p50 with `appAfterSnapshotOverheadP50` 20, and
five candidates in that region were rejected on measurement. Four rejections
were possible because `performance.now()` in this webview steps in whole
milliseconds, so sub-millisecond phases could not be split. This lane builds
the finer clock and stops before proposing a fix: it adds nanosecond native
marks, proves the gate with non-launching tests, and leaves the phase
measurement queued for a quiet machine (command and expected table below).

## Clock and marks

Native stamps use `mach_absolute_time()` converted with
`mach_timebase_info()` (125/3 on Apple Silicon, so raw ticks are not
nanoseconds). Values recorded in the sample are nanosecond deltas from an
origin, never raw ticks. The origin is the dlopen constructor stamp in the
clang-built shipped library, and the first bracket otherwise (TinyCC ignores
the constructor attribute). Differences between two native marks are exact;
placing the origin on the process timeline uses one calibration pair taken in
the report handler (native delta from `shim_startup_mark_now`, next to epoch
time from `performance.timeOrigin + performance.now()` in the same call), and
is recorded as `nativeOriginOffsetMs`.

| # | mark | stamped where |
| --- | --- | --- |
| 0 | `shimLoaded` | `shim/prelude.c` dlopen constructor (origin, value 0) |
| 1 | `appLoadEntered` | `shim/app.c`, entering `shim_app_load` |
| 2 | `appLoadDone` | `shim/app.c`, leaving `NSApplicationLoad()` |
| 3 | `firstPumpEntered` | `shim/app.c`, first `shim_pump` entry only |
| 4 | `windowNewEntered` | `shim/window.c`, entering `shim_window_new` |
| 5 | `windowCreated` | `shim/window.c`, after `initWithContentRect:...` |
| 6 | `webviewConfigDone` | `shim/webview.c`, after configuration init |
| 7 | `webviewCreated` | `shim/webview.c`, after `WKWebView` init |
| 8 | `loadRequestEntered` | `shim/webview.c`, entering `shim_webview_load` |
| 9 | `loadRequestBuilt` | `shim/webview.c`, after `NSURLRequest` built |
| 10 | `loadRequestIssued` | `shim/webview.c`, after `loadRequest:` sent |
| 11 | `menuInstallEntered` | `shim/menu.c`, entering `shim_menu_install` |
| 12 | `menuInstalled` | `shim/menu.c`, after main menu set and ready check |
| 13 | `firstFrameReportReceived` | fixture report handler via `shim_startup_mark_now` |

Navigation commit and document response have no shim bracket on the main
window path: that path installs no navigation delegate at startup, and adding
a probe-only delegate would perturb the launch being measured. Both stay
inside the `loadRequestIssued` to `firstFrameReportReceived` span, and the
measurement below cross-checks that span against the page's millisecond
`docServedAt` anchor. First paint is bracketed at report receipt, the same
callback the existing millisecond anchors use.

## Gate

Inert unless a probe asks, gated exactly as `CRUST_STARTUP_PROBE_OCCLUSION`
is: launch env `CRUST_STARTUP_PROBE_OCCLUSION=1` plus `CRUST_TEST=1`, each
exactly `1`, read in C (`shim/prelude.c`) and in TS (`nativeMarksEnabled` in
`scripts/perf/startup-app-sample.ts`, used by the fixture entry). No config
key enables it and a normal launch carries neither flag. Disabled means no
clock read at any bracket, one cached flag branch. `shim_startup_enable`
re-reads the same pair through the gate and answers 0 without it, so a caller
cannot turn marks on in a shipped launch. The fixture entry additionally
requires `CRUST_STARTUP_OUT`, and only calls the shim read after the first
frame report, so the measured path never loads the shim early for the marks.

The existing sample fields are unchanged and `nativeMarks` plus
`nativeOriginOffsetMs` are additive and probe-only: `marks`, `totalMs`,
`afterSnapshotMs`, `painted`, `framesDrawn`, `shim` and `conditions` still
carry every field the budget reads.

## Non-launching gates

- `bun check`: No type errors in 1,797 files, rc=0
- `bun run check:lines`: PASS, no file exceeds 200 lines
- `bun run build:native`: PASS, 176 declared, 0 missing (dlopen)
- `bun test scripts/perf/startup-app-sample.test.ts`: 13 pass, 0 fail
- `probe-run bun test src/platform/darwin/shim.test.ts src/platform/darwin/arity.test.ts`: 14 pass, 0 fail
- `bun test scripts/perf/fixtures/startup-app/probe-occlusion.test.ts scripts/perf/startup-budget-keep.test.ts`: 5 pass, 0 fail
- TinyCC compile of the full main shim (audit prelude prepended, as `cc()` does): compiles, and with no probe env `shim_startup_marks_enabled` answers 0, `shim_startup_enable` answers 0, `shim_startup_mark_now` answers -1
- `probe-run bun test src/platform/darwin/shim-audit.test.ts`: 3 pass, 0 fail (the audit prelude still compiles beside the new marks)
- `bun run verify:package`: PASS, 47 checks, including TinyCC compiling the shipped shim source from the installed tarball
- `bun test scripts/perf/startup-budget.test.ts scripts/perf/startup-budget-gate.test.ts scripts/perf/startup-budget-plan.test.ts scripts/perf/startup-budget-fixture.test.ts scripts/perf/startup-structural-checks.test.ts scripts/perf/startup-bare-arms.test.ts`: 53 pass, 0 fail
- Combined rerun of the shim, arity, sample and probe-occlusion files: 29 pass, 0 fail

The gate-off proof needs no window: with the probe flag deleted from env,
`shim_startup_marks_enabled` answers 0, `shim_startup_enable` answers 0, and
`shim_startup_mark_now` answers -1 (`shim.test.ts`). The TS gate tests pin off
by default, off with either flag alone, and off for any spelling but exactly
`1`. The fake-clock test drives `nativeMarkRecord` with increasing deltas and
pins ordered, non-decreasing marks in C order, with unset deltas omitted. The
full suite was not run: only the targeted files above ran. No app window was
launched for these gates, and no measurement was taken in this lane after the
quiet-machine instruction: a quiet startup measurement is queued in the main
checkout behind a load-under-1.6 gate, so the phase measurement waits for
that machine state instead of competing with it.

## Measurement (queued, not taken here)

Attempted before that instruction, for the record: a shipped-only loop ran
for 9 minutes 31 seconds against a genuine clean gate (one-minute load at or
under 2.0 before a launch, no raised ceiling). Load moved 2.96 to 2.08 over
the first five minutes, dipped to 1.99, 1.89 and 1.94 for four warmup
launches, then sat at 2.04 to 2.62. Frontmost was `ghostty` before and after
each of those four launches, so focus held. Each warmup launch exited 1
after about 20 seconds with no sample written (window created, no first
frame report), so the counted clean count stayed 0 and no phase number is
claimed from those attempts. The queued run below uses the budget driver,
which spawns the binary directly with piped stdio, not the shell form those
attempts used.

Exact command to run once the machine is free (from the repo root, one call;
prints frontmost before and after, and every launch inside the budget goes
through the budget's own direct spawns under the `probe-run` wrapper):

Run:

```sh
B=$(osascript -e 'tell application "System Events" to get name of first process whose frontmost is true'); echo "frontmostBefore=$B"; probe-run -c "bun scripts/perf/startup-budget.ts --runs 11 --keep docs/reviews/perf/startup-native-marks"; rc=$?; A=$(osascript -e 'tell application "System Events" to get name of first process whose frontmost is true'); echo "frontmostAfter=$A rc=$rc"
```

Expected phase table, from the kept app-arm samples in that directory
(`startup-budget-app-*.json`, warmups suffixed `-warmup` and excluded):

| span | expected columns |
| --- | --- |
| each adjacent mark pair, 13 spans | p50, min, max in ms (nanosecond deltas divided by 1e6), n |
| `shimLoaded` to `firstFrameReportReceived` total | p50 in ms, against the sample's `totalMs` and `afterSnapshotMs` |
| per counted run | load before (and the sample's own conditions where present), frontmost before and after, `nativeOriginOffsetMs` |
| document cross-check | per run, `docServedAt` relative to the native origin, shown inside the `loadRequestIssued` to `firstFrameReportReceived` span |

Reading the table: a span between an entered mark and its done mark is the
pure native call (`appLoadEntered` to `appLoadDone`, `windowNewEntered` to
`windowCreated`, `loadRequestEntered` to `loadRequestBuilt` to
`loadRequestIssued`, `menuInstallEntered` to `menuInstalled`, and the
webview configuration and creation calls). A span between two unrelated
marks also carries the TypeScript and FFI work between those calls, plus any
timer wait the launch tail takes. Crust-owned cost is what the bare floor
does not pay: the configuration creation, the TS window setup between
webview creation and the load request (including the content-world bridge
install inside that span), and the menu install. Document response and first
paint sit inside the final span; the cross-check row places the page's
millisecond `docServedAt` anchor inside it, and the native marks bound that
span at nanosecond resolution.
