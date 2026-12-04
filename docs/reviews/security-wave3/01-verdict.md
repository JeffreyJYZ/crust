# Verdict on the wave-3 security review

**Local only — do not push.** This directory records an unpatched privilege escalation; publishing it to
a public repository before the fix is disclosure, and the owner has not chosen that.

Verified against the tree at `81068ae` by three read-only lanes. Findings and briefs beside this file;
raw reports in `verify-window.md`, `verify-process.md`, `verify-data.md`.

## What holds

| # | Finding | Verdict | Decisive line |
| --- | --- | --- | --- |
| 3 | `window.create` can cross the capability boundary | **confirmed, high** | `window-create.ts:91` writes the page label into the child URL, `handler.ts:63-64` mints a seed-bound token, `invoke.ts:74` grants from the bound label |
| 4 | `shell.output()` can hang after the child exits | **confirmed, medium** | `shell.ts:128`, `shell-stream.ts:70-71` — no deadline, no abort, no destroy |
| 5 | `shell.kill()` never escalates to SIGKILL | **confirmed, medium** | `shell.ts:181`; the sidecar already does grace-then-kill at `sidecar-commands.ts:117-128` |
| 7 | Download history grows without a limit | confirmed but overstated | `downloads.ts:37,111,83` — unbounded map of small metadata rows, no bytes or handles retained |
| — | Downloaded **files** are never deleted from disk | **real, missed by the review** | `platform/darwin/downloads.ts:44-47` |

Finding 3 is the one that matters: no caller-label check exists (`window.ts:78` passes only args,
`window-create.ts:100` blocks only open or tracked labels), and configurations with genuinely differing
grants are reachable, so this is a boundary failure rather than a theoretical one.

## What does not hold

| # | Claim | Why it fails |
| --- | --- | --- |
| 2 | sidecar output has no limit | a 256-frame drop policy bounds the page-bound queue (`events.ts:21,104`). The pipe read is uncapped (`sidecar-process.ts:22-37`), so this is CPU burn, not flooding |
| 6 | sidecar readers stay stuck | `sidecar-control.ts:88-91` leaves readers open, but no page-awaitable path exists (`sidecar-types.ts:108-113`), so nothing hangs a caller |
| 8 | sidecar symlink escape | `sidecar-locate.ts:44-51` does skip `realpath` (shell does not, `shell-resolve.ts:8,37`), but exploiting it needs write access inside the app bundle |
| 1 | child processes inherit the bridge credential | `runtime-host.ts:102` sets the variable in **dev only**, and the value is the main **document** token (`vite.ts:16`), not the process seed. The env spread is real (`shell.ts:97`, `sidecar-control.ts:70`) with no scrub step, and `printenv` appears only in the test fixture (`shell-fixture.ts:21`), not the shipped allowlist (`shell-resolve.ts:66-76`) |
| 9 | shell tests do not cover a SIGTERM-ignoring child | they do: `shell-reap.test.ts:22-24,122,132`. The kill-escalation path itself is untested (`shell.test.ts:100-112`), which is a narrower gap |

## Is the review good

Yes, with corrections. It is accurate about what exists — all five "already fixed" claims it re-checked
do hold in the code (`path-rule.ts:9-14`, `validate-security.ts:112-125`, `validate-windows.ts:33,40-45`,
`shell-resolve.ts:8,84-101`, `child-reap.ts:20-31,67-77`) — so it read the tree instead of repeating old
reports. Its failure mode is ranking, not invention: it puts the dev-only document token at "high" and
leads with it, while the one genuinely severe issue is confirmed on evidence. It also misses the larger
half of its own download finding, which is that the files are never removed from disk.

Reported priority it got wrong in one place: 1 belongs below 3 and 4, not above them.

## What to fix, in order

1. `window.create` — mint a non-seeding child token for an authorised label and stop appending the process
   seed from `window-create.ts:83-95` / `window.ts:78`.
2. `shell.output()` — a deadline or abort so an inherited pipe cannot hold the promise forever.
3. `shell.kill()` — reuse the sidecar's grace-then-SIGKILL path.
4. Download rows and files — a prune on completion plus removal of the finished file.

Items 2–4 need tests; item 1 needs one that asserts a page cannot obtain a label it was not granted.
