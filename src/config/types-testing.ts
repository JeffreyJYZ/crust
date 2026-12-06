/**
 * The probe policy's vocabulary, split from `types.ts` so that file stays under the line cap.
 *
 * `testing.activation` is how a probe run treats the app's activation. `auto` (the default) is an
 * ordinary launch, where `app.activate` decides. `none` never activates at launch, and an
 * accessibility read that needs an active app answers `needs-activation` instead of an empty tree.
 * `on-demand` also launches without activating, and the first accessibility read that needs the app
 * active raises it exactly once. Page-level testing (`testing.*`, `window.capture`) needs no
 * activation in any of the three modes.
 */
export type TestingActivation = "auto" | "none" | "on-demand";

/**
 * `testing.space` places the probe's windows on a Space the human is not looking at. `own` is the
 * only value: the platform chooses the Space by rule, and a config file can never name the human's
 * Space 4. Absent is today's behaviour, windows on the current Space.
 */
export type TestingSpace = "own";

/** The probe config section; `activation` on every platform, `space` only where it is real. */
export interface TestingConfig {
	/** Defaults to `auto`. */
	activation?: TestingActivation;
	/** Defaults to absent, which is the current Space. */
	space?: TestingSpace;
}
