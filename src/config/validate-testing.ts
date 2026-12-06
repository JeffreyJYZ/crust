import type { Validator } from "./validator.ts";

export const TESTING_ACTIVATIONS = ["auto", "none", "on-demand"] as const;

/** Both are enums rather than free text, so a misspelling cannot silently mean "the default". */
export const TESTING_SPACES = ["own"] as const;

/**
 * `testing.activation` is an enum, not free text: `auto` is an ordinary launch, `none` never
 * activates, and `on-demand` activates once for the first accessibility read that needs it. A
 * misspelling would otherwise read as "some string" and silently fall back to `auto`, the exact
 * focus theft the section exists to stop, so it is refused here naming the accepted set.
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
	enumMember(v, "testing.activation", testing.activation, TESTING_ACTIVATIONS);
	enumMember(v, "testing.space", testing.space, TESTING_SPACES);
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
