/**
 * One place for the timings and thresholds the four arms share. A frame is a
 * `requestAnimationFrame` tick in the page; a beat is a `setInterval` tick, which
 * keeps running when WebKit suspends the display link. Beats separate a stalled
 * rAF from a dead page.
 */
export const APP_NAME = "Occlusion crust";
export const BINARY_NAME = "crust-app";
export const WINDOW_LABEL = "main";

/** The arm's page reads this from its backend command; the hold label is the window label. */
export const ARM_ENV = "OCCLUSION_ARM";

/** Default launch budget for arms with no capture (A and B). */
export const LAUNCH_TIMEOUT_MS = 15_000;

/** Settling and sampling windows for the no-capture arms. */
export const ARM_A_SAMPLE_MS = 1_200;
export const ARM_B_SAMPLE_MS = 1_200;
export const ARM_B_TTL_MS = 9_000;

/**
 * A capture has its own hard deadline of 5000 ms (`SNAPSHOT_TIMEOUT_MS` at
 * `src/platform/darwin/snapshot.ts:54`). One capture is one bound; two inside one
 * launch would spend 10 s of a 15 s wall before any hold, release or re-poll.
 */
export const CAPTURE_BOUND_MS = 5_000;
/** Measured launch-to-first-report is about 1 s; the rest is headroom for helpers. */
export const STARTUP_MS = 2_000;
/** The probe drains buffered stdout for 500 ms after its match; one more second is headroom. */
export const FLUSH_MS = 1_000;

/** The three waits a restore arm performs before its single capture. */
export const SETTLE_MS = 300;
export const SAMPLE_MS = 900;
/** Explicit release uses a TTL longer than its whole measured sequence, so only release restores. */
export const C_TTL_MS = 6_000;
/** TTL expiry holds for 1500 ms, then the wait below crosses that deadline. */
export const D_TTL_MS = 1_500;
export const D_EXPIRY_WAIT_MS = 1_700;

/** Derived bounds, not numbers raised until green: startup + every wait + one capture + flush. */
export const C_BUDGET_MS = STARTUP_MS + 2 * (SETTLE_MS + SAMPLE_MS) + CAPTURE_BOUND_MS + FLUSH_MS;
export const D_BUDGET_MS =
	STARTUP_MS + SETTLE_MS + SAMPLE_MS + D_EXPIRY_WAIT_MS + SAMPLE_MS + CAPTURE_BOUND_MS + FLUSH_MS;

export const BUILD_TIMEOUT_MS = 180_000;
export const CODESIGN_TIMEOUT_MS = 30_000;

/** rAF at ~60 Hz clears these easily; a suspended display link never does. */
export const PROGRESS_MIN = 20;
export const PROGRESS_MIN_C = 12;
export const STALL_MAX = 3;

/** The backend's report prefix, the done tag and the probe's proving line. */
export const REPORT_PREFIX = "  occlusion ";
export const DONE_TAG = "done";
export const DONE_LINE = /occlusion done /;

/** Exit codes: green, red, and the distinct inconclusive outcome. */
export const EXIT_PASS = 0;
export const EXIT_FAIL = 1;
export const EXIT_INCONCLUSIVE = 2;
