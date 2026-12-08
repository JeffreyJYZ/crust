/**
 * Whether this process is a test run. Two mechanisms already exist and neither is new: `bun test`
 * sets `NODE_ENV=test`, which `app-log.ts` reads, and the e2e harness sets `CRUST_TEST=1`, the gate
 * that registers the `testing` namespace (`plugins/core.ts`).
 *
 * A test run must never activate its app. Starting AppKit alone was measured harmless on
 * 2026-12-08: `-[NSApplication isActive]` stayed false after `NSApplicationLoad`,
 * `sharedApplication`, `setActivationPolicy:0` and `finishLaunching`. The activation selector is
 * what pulls the process in front, and a window create sends it by default (`app.activate` is
 * `always`), which is how a lane running `bun test` took the owner's focus repeatedly.
 *
 * Read on every call, never captured once, so a child that inherits either variable is covered.
 */
export function isTestRun(env: Record<string, string | undefined> = process.env): boolean {
	return env.CRUST_TEST === "1" || env.NODE_ENV === "test";
}
