/**
 * Every test process is a test run, whichever command started it.
 *
 * `NODE_ENV=test` is what `bun test` sets, and `isTestRun()` accepts it, but the `testing` namespace
 * is gated on `CRUST_TEST=1` alone (`plugins/core.ts`), so a bare `bun test` used to register 34
 * namespaces and fail the skill table's 35, while `crust dev` in the same shell was indistinguishable
 * from a probe. Setting it here makes the two entry points (`bun test` and `bun run test`) agree, and
 * a child spawned from a test inherits it, which is what keeps a probe from activating itself.
 */
process.env.CRUST_TEST = "1";