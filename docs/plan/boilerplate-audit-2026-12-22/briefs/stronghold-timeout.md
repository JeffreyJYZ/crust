# Fix stronghold-binding test timeout under full suite load

Read `/Users/jyz/dev/crust/AGENTS.md` first. Follow the shared rules in `/Users/jyz/dev/crust/docs/plan/boilerplate-audit-2026-12-22/briefs/shared.md` (no banned tools, no background shells, no commit/push, edit only assigned files, no em dash, targeted foreground checks only).

The full `bun run test` run on branch `fix/boilerplate-audit` failed one test:
`src/plugins/stronghold-binding.test.ts` `entry binding > an old vault still opens, keeps its secrets and is migrated on disk` timed out after 5000ms. The machine load was high during the parallel suite (`scripts/perf/off.test.ts` printed loadavg 49.02), so the test may be doing real crypto/disk work under a too-tight default timeout. Per the user rule every repo failure is ours to fix, never call it pre-existing.

Own only:
- `src/plugins/stronghold-binding.test.ts`
- and any stronghold test helper it imports only if a real fix requires it; report if you believe production code needs a change instead of editing it silently.

Task:
1. Read the test and measure its real duration in isolation and under load if feasible without launching GUI apps or background shells. Find the root cause of the 5000ms timeout: tight per-test timeout, real Argon2/crypto work, lock contention, or a slow path in the binding.
2. Fix the root cause minimally. If the test legitimately does expensive crypto, give it an explicit realistic timeout (and document why) rather than weakening the assertion; if it is doing needless work per test or contending, fix the test setup. Keep the assertion's security coverage intact.
3. Run the targeted test in the foreground (it should finish quickly) and report exact command/output. Write a concise report to `docs/plan/boilerplate-audit-2026-12-22/reports/stronghold-timeout.md` with root cause, fix, timing, and checks. Do not edit any other file. Report exact diff in the final message.
