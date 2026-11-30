# D — e2e for a driven inactive run with `testing.hold`

Status: **PASS** (2026-11-30), two consecutive green runs at 41/41 assertions, ~24.1 s each.
No src or site file was touched. No commit, push or CI watch.

## Why arm C was split

The first shape made C prove both restore paths in one launch. It made two
`window.capture` calls, and each has its own hard 5000 ms deadline
(`SNAPSHOT_TIMEOUT_MS` at `src/platform/darwin/snapshot.ts:54`). Ten seconds of capture inside a
15000 ms wall left no room for the hold, release, TTL expiry and the two post-release polls, so
the probe hit its deadline and printed INCONCLUSIVE. That was a budget error, not a feature error.

C and D are now separate launches with one capture each and independently derived deadlines:

- `C_BUDGET_MS = STARTUP 2000 + 2 × (SETTLE 300 + SAMPLE 900) + CAPTURE 5000 + FLUSH 1000 = 10400`.
  C waits twice (before and after explicit release) and captures once.
- `D_BUDGET_MS = STARTUP 2000 + SETTLE 300 + SAMPLE 900 + EXPIRY_WAIT 1700 + SAMPLE 900 + CAPTURE 5000 + FLUSH 1000 = 11800`.
  D waits for the 1500 ms TTL to expire, then polls and captures once.
- A and B have no capture and keep the 15000 ms default.

STARTUP covers the measured ~1 s from launch to first report plus headroom for `probe`'s helpers.
FLUSH covers `probe`'s 500 ms stdout drain plus headroom. Neither number was raised until green;
both are the sum of waits the driver actually performs plus one capture deadline. Measured use:
C 7993–8059 ms of 10400, D 9397–9436 ms of 11800, with the full 5000 ms capture deadline spent.

## What the harness does

`bun run e2e:occlusion` builds one fixture through `crust build`, ad-hoc signs it, then launches the
bundle's binary directly four times (never `open`) with `CRUST_TEST=1` and
`OCCLUSION_ARM=A|B|C|D`. Config is `testing: { activation: "none" }` plus `app.activate: "never"`;
without the second line, window creation raised the app and the control became nondeterministic.
Every launch samples the frontmost app three times while the app runs and reads the pointer through
Core Graphics before and after. Pointer drift belongs to the human — the harness only reads it —
so it is reported beside each arm but never asserted as a defect. A timeout still prints
INCONCLUSIVE and exits 2, never a false PASS or FAIL; a run with zero drawn frames fails.

Files: `scripts/e2e-occlusion.ts`, `scripts/occlusion/**`, one `package.json` script line
(`e2e:occlusion`), this report. Every file is at or under 200 lines; `bun check` is clean.

## Measured arms

Reproduce: `probe-run -c 'bun run e2e:occlusion'`. Two runs, both 41/41, 24.1 s.

| arm | frames | beats | launch wall / budget | result |
| --- | --- | --- | --- | --- |
| A — no hold | 0 in 1201 ms | 4 | 3356–3369 / 15000 ms | PASS: frames flat, page alive, `hasFocus() === false` |
| B — `testing.hold` | 70 in 1200 ms | 11 | 2101–2105 / 15000 ms | PASS: hold ok, progress well past the stall |
| C — explicit release | 52–53 in 901 ms, then 0 in 901 ms | 8, then 0–1 | 7993–8059 / 10400 ms | PASS: release restores rAF and the composited bit |
| D — TTL expiry | 51–53 in 900 ms, then 0 in 900 ms | 8, then 1 | 9397–9436 / 11800 ms | PASS: expiry restores rAF and the composited bit |

Frontmost was `ghostty` for all twelve samples across both runs; `document.hasFocus()` was false in
every arm. Named errors were driven in C: `duplicate-label`, `bad-request` (ttlMs 0, rejected by
the handler), `not-found` (unknown release); D's post-expiry release answers `not-found` with
"expired". No survivors after any launch; scratch removed.

## Composited read

After both explicit release and TTL expiry, `window.capture { ignoreOcclusion: true }` answers:

```json
{"ok":false,"code":"handler-error","message":"crust: window.capture: WebKit never called the snapshot completion handler: this view has no composited picture (an offscreen window that has never been shown), so window.capture cannot produce a PNG; show the window so WebKit composites it, then retry (waited 5000 ms)","label":"main"}
```

A never-composited view never calls WebKit's completion handler, so the shim reports `handler-error`
after its 5000 ms deadline rather than `no-picture`. Both spellings name the same platform fact: no
composited picture at read time. Combined with rAF progressing while held and stopping after the
restore, that is the pre-hold composited state. The named errors and the two restore paths are
independent assertions; a broken release fails C, a broken TTL fails D.
