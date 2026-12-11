import type { CrustConfig } from "crust";
import { fixtureApp } from "./fixture.ts";

/**
 * The opt-in Space arm: the same app placed on a Space no display shows and
 * never activated. The SkyLight unit compile, the Space reads and the move are
 * real costs, so they stay measurable for a probe that chooses them, but they are
 * not part of the default arm's budget. This arm needs the harness hold.
 */
export default {
	...fixtureApp,
	testing: { activation: "never", space: "own" },
} satisfies CrustConfig;
