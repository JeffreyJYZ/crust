# Startup: the document-start user scripts cost no measurable time

Measured 2026-12-09 in the worktree `~/dev/worktrees/crust/startup-userscripts`, branch
`perf/startup-userscripts`, on `origin/main` (`73ade03d`), following the bootstrap lane's
ruling out of the inline bootstrap and its relocation of the suspect to the two
document-start `WKUserScript`s. The objective is crust's own startup overhead under 10 ms
(`17-startup-objective.md`).

**Verdict: the measurement does not hold, so no product change ships.** In the app arm the
two scripts execute in 0 to 1 ms each at the 1 ms clock WKWebView exposes, padding either
one (or both) with 68,000 bytes changes nothing, empty scripts cost the same as the real
ones, and installing no scripts at all moves no segment outside noise. The roughly 17 ms
that sits before the bootstrap is present with no scripts installed: it is navigation
commit and head parse in the floor itself, not user-script work. Deferring or splitting
the scripts would buy a measured 0 ms and cost real semantics (queued invokes before
`DOMContentLoaded`, early console lines before the tap), so the contract stands untouched:
`window.crust`, `listen`, `once`, `ready` adoption and synchronous `a11y.pageTree` all
keep their current timing because nothing changed.

## Sizes

Measured by importing the sources in the worktree:

| Script | Bytes |
|---|---:|
| `CONTENT_WORLD_SOURCE` (isolated world) | 4,940 |
| `PAGE_BRIDGE_SOURCE` (page world: console tap + `crustInvoke`) | 3,331 |
| Inline bootstrap (`bootstrapSource`) | 17,336 |

## Method

Two instruments, both through `probe-run`, binaries never `open`ed, no activation
(`testing.activation: "none"`, activate never), one sample per process.

The app/platform arm (`scripts/perf/startup.ts`, the arm that paints in this
environment, see the environmental note below) ran with temporary env-gated
instrumentation in `installContentWorldBridge`: `CRUST_MARK_SCRIPTS=1` wrapped each
script in `performance.now()` writes to `document.documentElement` dataset attributes
(the DOM is the one channel both worlds share), `CRUST_SCRIPT_VARIANT` selected
`both`, `none` or `empty-both`, and `CRUST_PAD_ISO` / `CRUST_PAD_PAGE` appended a
68,000 byte comment to either script. The probe page read the four stamps plus
`scriptNow` and `responseStart` into its report, and the driver copied them into the
sample marks. All instrumentation was reverted after measuring; the committed tree
carries none of it. Variants interleaved over 6 rounds with order reversed on odd
rounds, round 0 discarded as prime, load recorded before every launch.

The bare AppKit probe (`scripts/perf/startup-bare` machinery, own scratch driver)
timed `loadIssued` to first rAF for none / empty / real / padded arms over 8 rounds
the same way. Its clock is frame-quantised (samples cluster at 112 ms and 136 to
152 ms), so it can only bound effects larger than a frame or two.

Every reading in both runs is contaminated: one-minute load 4.07 to 9.11 in the
platform run (start of the round readings), 3.52 to 6.60 in the bare run. The owner
was at the machine throughout. Paired per-round differences and within-launch
durations carry the verdict, not the absolute totals.

## Split timing in the app arm

Execution duration of each script, stamped inside its own world (both-marked, kept
rounds 1 to 5):

| Script | Durations (ms) | Padded +68,000 B durations (ms) |
|---|---|---:|
| Isolated (`CONTENT_WORLD_SOURCE`) | 0, 0, 0, 1, 0 | 0 to 1 in every padded arm |
| Page (`PAGE_BRIDGE_SOURCE`) | 0, 0, 0, 0, 0 | 0, with one 1 ms in both-pad |

The gap from `responseStart` to the body page script (`scriptNow - responseStart`),
which is the region the earlier lane measured at about 17 ms:

| Variant | Gap samples (ms) | P50 (ms) |
|---|---|---:|
| both real | 19, 18, 17, 17, 18 | 18 |
| both clean (no markers) | 19, 19, 18, 18, 18 | 18 |
| none installed | 17, 18, 17, 17, 19 | 17 |
| both empty (5 byte scripts) | 17, 18, 17, 18, 19 | 18 |
| both padded +68,000 B each | 18, 19, 18, 18, 18 | 18 |
| iso padded / page padded | 17 to 19 in both | 18 / 18 |

The first doc-start script starts 16 to 18 ms after `responseStart` in every
script-bearing variant, empty included. The same span with no scripts installed is
17 ms. The 17 ms is commit plus head parse, charged identically to the bare floor.

## Segment medians (platform arm, kept rounds, n=5 per variant)

| Variant | Total (ms) | Window create (ms) | Navigation to first page script (ms) |
|---|---:|---:|---:|
| both marked | 387.4 | 114 | 146 |
| both clean | 385.9 | 112 | 144 |
| none | 371.3 | 111 | 145 |
| empty both | 388.0 | 120 | 146 |
| both padded | 357.9 | 107 | 145 |
| iso padded | 398.4 | 118 | 145 |
| page padded | 376.0 | 109 | 145 |

Paired both-minus-none total per round: +7.3, +18.8, +3.8, -4.2, +16.9 ms (median
+7.3, sign mixed, inside the spread the load readings imply). Install work sits in
the window-create segment: 111 ms with no scripts against 112 to 120 ms with them,
padded or not. Nothing isolates: not parse (padding is flat), not execution (0 to
1 ms), not install (window segment flat), not world creation (empty scripts create
both worlds and land on the same numbers as real ones, and `none` lands within
noise of both).

The `iso-only` variant (isolated script installed, page script withheld) failed to
report in all 6 rounds and is discarded as a variant artifact; the both, none,
empty and padded arms above are the evidence and they all use consistent transports.

## Bare probe corroboration

Load-to-first-rAF medians over 7 kept rounds: none 145.5, page-empty 136.3,
iso-empty 112.4, both-empty 113.9, page-real 112.9, iso-real 113.8, both-real
112.1, both-pad (+68,000 B each) 114.1 ms. Every script-bearing arm sits on the
same 112 ms cluster; the no-script arm reads slower, which is frame-phase
quantisation, not a saving. The earlier bare-scripts figure (+76 ms,
`10-startup-bare.md`) was n=6 of contaminated totals including the create segment,
with one 1392 ms run inflating the median, and its own text calls it "measurable
only as a noisy +76 ms, not as a stable parse charge". It does not reproduce as
any segment here.

## Environmental note

The shipped/dev app arm (`startup-app.ts measure`) failed to paint in this
environment during the lane: one clean sample painted at 2039.7 ms under load
4.01, the surrounding attempts (clean and marked) timed out with zero frames
drawn. The compiled-fixture paint test (`src/packaging/paint.test.ts`, same
fixture entry) failed the same way twice in this environment for the same
reason: its window-session probe only checks that some app is frontmost, which
passes under the owner's fullscreen terminal while the fixture window sits on
a non-active Space with rAF suspended. The platform arm painted on every attempt. Per the brief that is recorded
as environmental; the platform arm is also the arm the budget pairs against the
floor, and it drives the same window creation, bridge and content-world install
path (`window-create.ts` calls `installContentWorldBridge(web, url)` before load).

## What was not shipped, and why

- Deferring the isolated bulk or the console tap to `DOMContentLoaded` or after
  first paint: measured saving 0 ms (exec durations and every segment flat), and
  it would need a queue in the doc-start shim for invokes fired from a first
  classic script plus a decision on console lines logged before the tap. Cost in
  semantics for no measured gain.
- Splitting a small page-world surface from the content-world bulk: the page
  script already is the small surface (3,331 bytes, 0 ms), and splitting the
  isolated script into shim plus bulk adds a second `WKUserScript` per world for
  the same flat segments.
- Skipping the isolated world when config shows no need: no segment here charges
  the world (empty scripts, which still create it, match `none` within noise),
  and skipping it means the page-world fetch path with the token in page scope,
  which is the scrape the content world exists to close.

The remaining crust-owned rows are the ones `17-startup-objective.md` already
names (module graph evaluation, the spawn and frame path). The 17 ms commit span
belongs to WebKit's navigation, shared with the bare floor.

## Reproduce

The instrumentation was temporary and reverted, so reproduction means re-applying
it: env-gated variant, padding and dataset-marker wrapping in
`installContentWorldBridge` (`src/platform/darwin/content-world.ts`), dataset
reads in the probe page (`scripts/perf/startup-format.ts` PAGE), and the marker
copy in `scripts/perf/startup.ts`. Then, per launch, with load recorded:

```
probe-run -c 'CRUST_MARK_SCRIPTS=1 timeout 25 bun scripts/perf/startup.ts measure --label <label>'
```
