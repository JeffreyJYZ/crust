# Startup inline document: rejected on re-run

Measured in `~/dev/worktrees/crust/startup-inline2` (branch
`perf/startup-inline2`), following the first experiment in
`15-startup-inline.md`. This is the record of a negative result; no code
from that branch is kept. Raw samples stay on that branch under
`docs/reviews/perf/startup/startup-inline2r-keep-platform/`.

## Result: inline loses

Inline loses on first frame: +42 ms p50 across 10 kept pairs, inline
faster in 0 of 10 pairs.

| stage | inline p50 | HTTP p50 | paired delta p50 | paired delta mean | inline faster |
| --- | --- | --- | --- | --- | --- |
| first frame (total) | 410 ms | 372 ms | +42 ms | +36.0 ms | 0/10 |
| window created to first page script | 139 ms | 146 ms | -5 ms | -3.8 ms | 6/10 |
| window created to document served | 139 ms | 128 ms | +14 ms | +14.6 ms | 1/10 |
| first page script to first frame | 44 ms | 15 ms | +42 ms | +34.8 ms | 0/10 |

Paired first-frame deltas in order, ms: 59, 12, 43, 2, 42, 80, 47, 3, 32, 40.

## Mechanism

First script to first frame is 44 ms inline against 15 ms HTTP at p50,
so removing the loopback round trip removed the overlap WebKit was using
to warm its compositor. The HTTP document arrives later to script, but
WebKit paints in the same millisecond it starts; the inline document
waits about 44 ms for its first frame in every pair.

Document served is 5 ms earlier at p50 on created-to-first-script
(139 ms against 146 ms, mean -3.8 ms, inline faster in 6 of 10), which is
the honest comparison since inline has no navigation entry. For HTTP the
document-served stamp is the navigation entry's `responseStart`; for a
`loadHTMLString:baseURL:` document there is no navigation entry at first
script (the anchor reads 0), so the harness falls back to first page
script for that stamp. The +14 ms created-to-document-served row compares
two different points and is not evidence about the document. The document
win, such as it is, is small, far from the 31.7 ms of the first
experiment, and it buys nothing at the frame.

## Limit: platform arm, not the shipped arm

The shipped-arm measurement refused at load 4.49, so the paired numbers
above are the platform arm's, and that is stated as a limit rather than
glossed. With the primed budget instrument through `probe-run`
(`bun scripts/perf/startup-budget.ts --runs 5 --keep ...`) the run printed
`startup-budget: REFUSED load 4.49 exceeds 2, contaminated`, exited 2,
and sampled nothing.

Paired numbers therefore come from the dev platform arm
(`bun scripts/perf/startup.ts measure`, platform, bridge, window and page
with the harness occlusion hold, prebuilt shim from `dist/native`, each
sample recording `shim.kind: "dist"`). It is a dev arm, not the shipped
binary. 2 prime pairs were discarded, then 10 interleaved pairs kept
(24 launches in all), order alternating pair by pair and
`CRUST_INLINE_DOCUMENT=0` selecting the HTTP arm. Load recorded before
every launch was 4.53 to 5.09 across kept runs, so every reading is
contaminated by the 2.0 ceiling and the paired deltas are the evidence,
not the absolute totals. Every launch went through `probe-run -c` with
the frontmost app captured before and after; Brave Browser (fullscreen)
was frontmost before and after all 24 launches, and no run left focus
elsewhere.

This rerun agrees with the cancelled lane it supersedes (first frame
paired delta p50 +30.8 ms there, created-to-first-script -5 ms), with a
stronger first-frame sign here: inline slower in 10 of 10 pairs.

## Security argument, unchanged

The security argument is unchanged from the first attempt, and nothing in
this record claims otherwise. `documentFor` in the bridge mints a document
token from the same ledger the document route uses, bound to the window
label the URL names, and puts that token in the base URL where the process
seed was. The seed never reaches the page, the HTML carries no token (the
page reads it from `location.search` as before), and `/` over HTTP still
requires a token before it serves anything. The rejection above rests on
the first frame, not on any change to that argument.

## Gates, on the code branch

- `bun check`: no type errors in 1802 files.
- `bun run check:lines`: pass.
- Targeted tests through `probe-run` (frontmost Brave Browser before and
  after each group): 45 pass in 8 files (document-load, document-inline,
  csp-nonce, csp-media, app-windows, handlers, revoked-document,
  token-revocation) and 38 pass in 8 files (window-create, arity,
  content-world, window-target, window-target-navigation, assets-reload,
  revoked-document, revoke-on-close). No full suite and no e2e, per the
  lane brief, with the owner at the machine.

This record is docs only, so those gates belong to the branch they ran on,
not to this one.
