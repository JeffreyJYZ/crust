import type { CrustConfig } from "crust";
import { fixtureApp } from "./fixture.ts";

/**
 * The real-app startup arm's default fixture: what a plain app pays. The window
 * stays on the current Space at its normal position and is never activated, so
 * the owner at the machine is not disturbed and the number carries no probe-only
 * Space placement. The Space placement is a separate, opt-in arm
 * (`crust.space.config.ts`, selected by `startup-app.ts measure --space`).
 */
export default {
	...fixtureApp,
	testing: { activation: "none" },
} satisfies CrustConfig;
