# Startup load-issue span split

Objective: crust's own startup under 10 ms. The clean phase table carried two
crust-side items, a shim dlopen and a load-issue span of 26.57 ms against the
bare floor's 22.9 ms. This lane takes the load-issue span apart before anyone
changes code for it.

## What the span actually brackets

The marks sit in `shim_webview_load` (`src/platform/darwin/shim/webview.c`):

- `loadRequestEntered` (8): entering `shim_webview_load`.
- `loadRequestBuilt` (9): after `+[NSURLRequest requestWithURL:]` returns.
- `loadRequestIssued` (10): after `-[WKWebView loadRequest:]` returns.

So `loadRequestBuilt` to `loadRequestIssued` brackets exactly one statement,
the `loadRequest:` send, selector lookup included. All of crust's request
preparation sits in the preceding span, `loadRequestEntered` to
`loadRequestBuilt`: `NSString` alloc and `initWithBytes:length:encoding:`,
`+[NSURL URLWithString:]`, the `NSString` release, and
`+[NSURLRequest requestWithURL:]`. There is no header assembly (no header
dictionary is built, `requestWithURL:` takes the URL only), no cache-policy
argument (the request carries the `requestWithURL:` default), and no token
work (the bridge token is already inside the URL string the caller passes;
the document route is unchanged by anything in this function).

## Scratch marks added, measured, removed

Temporary sub-marks, all deleted before commit, split both spans:

- 14: after the `NSString` init.
- 15: after `+[NSURL URLWithString:]` and the `NSString` release.
- 16: after `sel_registerName("loadRequest:")`, separated from the send.

A second scratch round stamped the TypeScript between `webviewCreated` (7)
and `loadRequestEntered` (8) with `performance.now()` stamps in
`window-create.ts`, also removed.

## The split

Fresh paired runs this lane (dev arm, TinyCC shim, one warmup per arm
discarded, 5 kept runs per round, crust and floor interleaved and rotated):

| span | round 1 p50 (ms) | round 2 p50 (ms) |
| --- | --- | --- |
| 8 to 14, NSString alloc and init | 0.001 | |
| 14 to 15, NSURL and release | 0.005 | |
| 15 to 9, NSURLRequest | 0.019 | |
| 8 to 9, whole request construction | 0.026 (range 0.024 to 0.026) | 0.025 |
| 9 to 16, loadRequest: selector register | 0.001 (range 0.000 to 0.001) | 0.000 to 0.001 |
| 16 to 10, the loadRequest: call itself | 27.734 (range 24.810 to 30.539) | 30.149 (range 29.023 to 30.512) |
| 9 to 10, the quoted span | 27.734 | 30.149 |

The absolute call values in these rounds are contaminated (see Conditions)
and run above the quoted clean reading of 26.57 ms; the split does not move
with load. Request construction stayed at 0.024 to 0.031 ms in every run
while the call ranged 24.8 to 30.5 ms. The shipped-arm samples already in
this tree say the same at n=52 (`startup-budget-app-*`):
`loadRequestEntered` to `loadRequestBuilt` p50 0.026 ms,
`loadRequestBuilt` to `loadRequestIssued` p50 25.890 ms (range 24.581 to
28.202).

Of the span, the WebKit call is the whole of it to three decimal places:
selector registration is 0.001 ms and there is no other statement between
the marks. Crust's preparation for the call is the preceding 0.026 ms,
which is 0.1 percent of the Entered-to-Issued total. Rebuilding the request
per window is that 0.026 ms; preparing it once would save at most that.

## Against the floor

Same interleaved rounds, bare floor arms (`startup-bare.ts`, millisecond
clock, `loadIssue` segment from `windowCreated` to `loadIssued`):

- `bare-launch` (finished launch, inline HTML document): 23 ms in all 5
  kept runs.
- `bare-http` (bridge running, `loadRequest:` to the bridge document URL
  with token, the closest floor path to crust's): 24 ms in all 5 kept runs.
  Its segment includes its own `NSURL` and `NSURLRequest` construction
  inside `bare_load_url`, the same construction crust pays 0.026 ms for.

The quoted clean comparison (crust 26.57 ms, floor 22.9 ms) therefore has
its whole 3.67 ms difference inside the `loadRequest:` send itself, not in
any crust statement between the marks. The sending webviews differ in
WebKit-side state (crust's carries the shared configuration with its scheme
handler and the two content-world user scripts, which WebKit copies at
creation), and that is platform cost inside identical work, not preparation
crust performs between `loadRequestBuilt` and `loadRequestIssued`. This
lane ends on that finding: no preparation at or above the 1 ms threshold
exists in or around the span's own statements, so nothing was changed.

## Adjacent span, for the record (outside the quoted span)

`webviewCreated` to `loadRequestEntered` is crust TypeScript and was
p50 2.666 ms in round 1 and 2.696 ms in round 2 (shipped samples: 1.651 ms).
Round 2 scratch stamps split it:

| TypeScript segment | p50 (ms) |
| --- | --- |
| webview created to pre-constraints (first-mouse IMP, media capture, contentView, addSubview, layer) | 1.667 |
| 4 constraints and their activation | 0.225 |
| constraints to bridge install (material check, title, collection behaviour, URL test) | 0.587 |
| `installContentWorldBridge` (token regex check, controller script count read, two user scripts on first window) | 0.156 |

The token work the brief asked about is the 0.156 ms bridge-install segment,
before `loadRequestEntered` and outside the quoted span. The 1.667 ms head
segment is window setup, already named as crust-owned in
`startup-native-marks/report.md`; it is not part of the 26.57 ms span and no
candidate in it was in scope for this lane.

## Conditions and launch discipline

Every window launch ran through `probe-run`, frontmost read by `osascript`
before and after each launch. Frontmost was `Finder` before and after all
24 measured launches and the gate test run, every launch painted
(`framesDrawn` 1, `painted=true`) and exited 0, and nothing was activated:
the probe config never activates and `probe-run` restored `Finder` after
each run. No launch was attempted with a terminal frontmost.

Load was over the 2.0 ceiling for every measured round (one-minute load
3.07 to 3.18 in round 1, 2.41 to 2.78 in round 2), so every fresh sample is
`contaminated=true` and no absolute fresh number is quoted as clean. The
split is the measurement: crust preparation held at 0.024 to 0.031 ms
across all 10 kept crust runs while the call moved with load, and the floor
arms interleaved in the same rounds held at 23 and 24 ms on their
millisecond clock.

## What shipped

No behaviour change. `shim_webview_load` and `window-create.ts` are
byte-identical to main after scratch removal. The one production change is
documentation in `shim/prelude.c`: the mark comment now states what each
span contains (8 to 9 is the whole request construction with no headers,
default cache policy, token already in the caller's URL; 9 to 10 is solely
the `loadRequest:` send, selector lookup included, no production marks
between them) and points here. Marks 0 to 13 are the production phase table;
scratch marks 14 to 16 and the TypeScript stamps existed only for this
measurement and are gone.

## Gates

- `bun check`: No type errors in 1,803 files
- `bun run check:lines`: PASS, no file exceeds 200 lines under src, scripts, examples, site, templates
- `probe-run bun test` on the bridge, document, window, shim and arity files (`src/bridge/server.test.ts`, `src/bridge/server-document.test.ts`, `src/bridge/document-token.test.ts`, `src/bridge/server/document-inline.test.ts`, `src/platform/darwin/window-create.test.ts`, `src/platform/darwin/content-world.test.ts`, `src/platform/darwin/shim.test.ts`, `src/platform/darwin/arity.test.ts`): 72 pass, 0 fail, 243 expect() calls across 8 files; frontmost Finder before and after, restored
