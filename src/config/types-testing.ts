/**
 * The probe policy's vocabulary, split from `types.ts` so that file stays under the line cap.
 *
 * `testing.activation` is how a test run treats the app's activation. In a test run it is the only
 * input and defaults to `on-demand`, which launches without activating and raises the app once on the
 * first accessibility read that needs it. `never` never activates and an accessibility read that
 * needs an active app answers `needs-activation` instead of an empty tree. `inherit` follows
 * `app.activate`, the explicit opt-out from the test-run default, and `always` forces activation on
 * every window create whatever `app.activate` says. In production the whole key is ignored and
 * `app.activate` decides. Page-level testing (`testing.*`, `window.capture`) needs no activation in
 * any mode.
 *
 * The old names `none` and `auto` are accepted by the validator as aliases for `never` and
 * `inherit`, so a config that shipped with them keeps working.
 */
export type TestingActivation = "never" | "on-demand" | "inherit" | "always" | "none" | "auto";

/**
 * `testing.space` places the probe's windows on a Space the human is not looking at. `own` is the
 * only value: the platform chooses the Space by rule, and a config file can never name the human's
 * Space 4. Absent is today's behaviour, windows on the current Space.
 */
export type TestingSpace = "own";

/** The probe config section; `activation` on every platform, `space` only where it is real. */
export interface TestingConfig {
	/** Defaults to `on-demand` in a test run; ignored in production. */
	activation?: TestingActivation;
	/** Defaults to absent, which is the current Space. */
	space?: TestingSpace;
}
