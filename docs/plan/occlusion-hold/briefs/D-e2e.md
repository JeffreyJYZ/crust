# Brief — e2e proving a driven inactive run survives with `testing.hold`

Repo: `/Users/jyz/dev/worktrees/crust/merge-main`, branch `fix/occlusion-hold`. One tree, no worktree.

## The proof this must produce

The whole point of `testing.hold` is that a harness can drive an app that never fronts, and keep `requestAnimationFrame`
running. That is the symptom the bug report recorded: with `testing.activation: "none"` and no hold, the injected
driver's rAF poll suspends and the run dies (a fresh no-hold probe stalled eval at 4003 ms); with activation on, the
app fronts for ~11 s per run. The unit tests prove the surface exists; this e2e proves the symptom is gone.

Three arms, in one run, each launching the built app with `testing.activation: "none"` so nothing ever fronts:

- **A — no hold.** The driver polls rAF and records drawn frames. Assert it does NOT progress: the frames stay flat
  and the driver reports the stall. This is the control, and it fails the run if the control behaves like a fix.
- **B — `testing.hold` with a TTL.** The driver calls hold, then polls rAF. Assert frames progress well past the stall
  point, and that the window never became active (`activation: "none"` held), and that the pointer never moved.
- **C — release and TTL expiry.** Assert the bit is actually restored: after explicit release, and separately after a
  short TTL expires, rAF stops progressing again, and the shim's composited read reports the pre-hold state. A hold
  that is never released must fail this arm.

Assert the named errors too, cheaply and in the same binary: a second hold with one label answers `duplicate-label`,
release of an unknown label answers `not-found`, a TTL outside `1..600000` answers `bad-request`.

## How

Follow the shape of an existing e2e rather than inventing one: read `scripts/e2e-window.ts` and
`scripts/window/proof.ts` (build through the CLI, ad-hoc sign, launch the bundle's binary directly — **never `open`**, it
routes through LaunchServices), plus `scripts/window/sandbox.ts`, `scripts/window/fixture/` and
`scripts/e2e-harness.ts` (`Verdict`, `probe`, `runCommand`, `guardFocus`, `restoreFocus`, `clearSurvivors`).

- Add `scripts/e2e-occlusion.ts`, its own `scripts/occlusion/` directory, a `fixture/` project with a page whose
  injected driver polls rAF and writes its frames to a result file, and a `package.json` script
  `"e2e:occlusion": "bun run scripts/e2e-occlusion.ts"`.
- The fixture must run with `testing: { activation: "none" }` and `CRUST_TEST=1`, and it must **not** front itself.
  Every launch is `probe-run`-safe: `guardFocus()` before, `restoreFocus()` in a `finally` that also runs on the three
  signals, `clearSurvivors()` for the binary, and the scratch tree removed.
- Budget every launch at 15 s; a timeout is INCONCLUSIVE and must print that word rather than a red verdict, because a
  defocused run stalls for reasons that are not the code. A run whose drawn-frame count is zero fails.
- No emoji progress, print one line per check, exit non-zero on any failed check.
- Keep every new file at or under 200 lines; split by responsibility.

## Rules

- `rg` not `grep`/`find`, scoped paths, `fd` for paths. No `sed`, no ad-hoc `python3`.
- `bun fmt <your paths only>`, never repo-wide.
- Run your own e2e until green: `bun run e2e:occlusion`. If it needs a person or would steal focus, stop and report
  INCONCLUSIVE with the exact line that failed — do not weaken an assertion to get green.
- Do not edit `src/` or `site/`. If the surface is missing what you need, report the exact command and argument shape
  instead of changing it. Do not touch lanes' plan files in `docs/plan/occlusion-hold/` except your own `D.md`.
- No commit, no push, no CI watch, no PR.

## Deliverable

`docs/plan/occlusion-hold/D.md`: the three arms, the measured frame numbers and wall times for each, and the verdict.
Reply with 8 lines max.
