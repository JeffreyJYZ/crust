# stronghold-binding test timeout

## Root cause

`src/plugins/stronghold-binding.test.ts` runs against a real vault derived with
PBKDF2-SHA256 at 600,000 iterations (the KDF floor enforced by
`stronghold-file-format.ts`). Each test does `legacyVault` (one derive) plus one or
more `open`/`reopen` (one derive each), so a single test performs 3-4 derivations.
Under the full suite load (loadavg ~49) those derivations exceed bun's default
5,000 ms per-test timeout, so `entry binding > an old vault still opens...`
failed even though the work is legitimate crypto, not a hang. No lock contention
or slow path in the binding: `bindStore` re-seals two entries and is fast; the
cost is entirely PBKDF2.

## Fix

Gave each of the three tests in the `entry binding` describe an explicit
`30_000` ms timeout via bun's `test(name, fn, timeout)` form, with a one-line
comment recording why (600k-round PBKDF2). No assertion weakened and no
production code changed. Security coverage is unchanged: the KDF floor (600k)
cannot be lowered, so the iterations stay at the real value.

Files changed:
- `src/plugins/stronghold-binding.test.ts`

## Timing

- Isolated run: 3 tests, 870 ms (864 ms before edit).
- Timeout now 30,000 ms per test.

## Checks run

- `bun test src/plugins/stronghold-binding.test.ts` -> 3 pass, 0 fail, 11 expect() calls, 870 ms.

## Unverified

- Full-suite behaviour under load not re-run here; coordinator should confirm
  the test no longer times out in the full `bun run test`.