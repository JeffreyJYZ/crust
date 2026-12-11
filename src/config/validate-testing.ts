import type { TestingActivation } from "./types-testing.ts";
import type { Validator } from "./validator.ts";

/** The three values plus `always`, in the order the refusal names them. */
export const TESTING_ACTIVATIONS = ["never", "on-demand", "inherit", "always"] as const;

/**
 * The old names, kept as aliases so a config that shipped with them keeps working. The validator
 * rewrites them to the canonical value above, so nothing downstream ever sees one.
 */
export const TESTING_ACTIVATION_ALIASES: Record<string, TestingActivation> = {
	none: "never",
	auto: "inherit",
};

/** Both are enums rather than free text, so a misspelling cannot silently mean "the default". */
export const TESTING_SPACES = ["own"] as const;

/**
 * `testing.activation` is an enum, not free text: `never` never activates, `on-demand` activates
 * once for the first accessibility read that needs it, `inherit` follows `app.activate`, and
 * `always` forces activation on every window create. A misspelling would otherwise read as "some
 * string" and silently fall back to the default, the exact focus theft the section exists to stop,
 * so it is refused here naming the accepted set. `none` and `auto` are accepted as aliases and
 * rewritten to `never` and `inherit`.
 *
 * `testing.space` is the same shape for the same reason, plus one more: a config file must not be
 * able to name a Space id. `"own"` is the only accepted value and asks the platform to pick a
 * Space that is not the human's; `"4"`, `4` and `{}` are refused naming the key.
 */
export function validateTesting(v: Validator, value: unknown): void {
	if (value === undefined) return;
	const testing = v.object("testing", value);
	if (!testing) return;
	v.only(testing, "testing", ["activation", "space"]);
	activationMember(v, testing);
	enumMember(v, "testing.space", testing.space, TESTING_SPACES);
}

/** Validate `testing.activation`, then rewrite an accepted alias to its canonical value. */
function activationMember(v: Validator, testing: Record<string, unknown>): void {
	const value = testing.activation;
	if (value === undefined) return;
	if (typeof value !== "string") {
		v.fail("testing.activation", activationExpected(), value);
		return;
	}
	const canonical = (TESTING_ACTIVATIONS as readonly string[]).includes(value)
		? value
		: TESTING_ACTIVATION_ALIASES[value];
	if (canonical === undefined) {
		v.fail("testing.activation", activationExpected(), value);
		return;
	}
	// The parsed object is what callers read, so the alias is normalised here, not later.
	testing.activation = canonical;
}

function activationExpected(): string {
	return `one of ${TESTING_ACTIVATIONS.map((mode) => `"${mode}"`).join(", ")}`;
}

/** One string out of a fixed set, or a refusal naming that set and what was there. */
function enumMember(
	v: Validator,
	path: string,
	value: unknown,
	accepted: readonly string[],
): void {
	if (value === undefined) return;
	if (typeof value !== "string" || !accepted.includes(value)) {
		v.fail(path, `one of ${accepted.map((mode) => `"${mode}"`).join(", ")}`, value);
	}
}
