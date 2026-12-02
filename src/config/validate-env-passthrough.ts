/** One validation for every config list of extra environment variables passed to a child. */

import { CHILD_SECRET_VARS, isChildSecret } from "@/plugins/child-env.ts";
import type { Validator } from "./validator.ts";

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Accept a list of variable names. Duplicates are harmless and ignored; a name on the always-removed
 * secret list is a config error that names it, because `childEnv()` would drop it anyway and an app
 * must not believe it can restore one.
 */
export function validateEnvPassthrough(
	v: Validator,
	obj: Record<string, unknown>,
	path: string,
): void {
	const list = v.stringArray(obj, "envPassthrough", path);
	if (list === undefined) return;
	list.forEach((name, index) => {
		const at = `${path}.envPassthrough[${index}]`;
		if (!NAME.test(name)) {
			v.fail(at, "an environment variable name", name);
			return;
		}
		if (isChildSecret(name)) {
			v.fail(
				at,
				`a name that is not always removed from children (${CHILD_SECRET_VARS.join(", ")})`,
				name,
			);
		}
	});
}
