/**
 * Filter validation for both panels. The native adapters flatten filters to a
 * string wire format whose separators are `|`, `;` and newline, so a name or
 * extension carrying one of those splits into the wrong groups. Bad filters are
 * the caller's mistake, refused by name before any native half runs rather
 * than throwing deep in a C string builder or changing the requested filter.
 */
import { CrustError } from "../bridge/errors";
import { DIALOG_FILTER_SPEC_MAX_UNITS, FILTER_DELIMITERS, filterSpec } from "./dialog-transport";

/** The page client serialises an omitted argument as null; a default parameter never sees it. */
export function normalizeOptions<T extends object>(value: T | null | undefined): T {
	return value ?? ({} as T);
}

export function validateFilters(filters: unknown, command: string): void {
	if (filters === undefined || filters === null) return;
	if (!Array.isArray(filters)) {
		throw new CrustError("bad-request", `${command}: "filters" must be an array`);
	}
	for (let index = 0; index < filters.length; index++) {
		const filter: unknown = filters[index];
		if (typeof filter !== "object" || filter === null || Array.isArray(filter)) {
			throw new CrustError("bad-request", `${command}: filters[${index}] must be an object`);
		}
		const { name, extensions } = filter as Record<string, unknown>;
		if (typeof name !== "string") {
			throw new CrustError(
				"bad-request",
				`${command}: filters[${index}].name must be a string`,
			);
		}
		if (FILTER_DELIMITERS.test(name)) {
			throw new CrustError(
				"bad-request",
				`${command}: filters[${index}].name contains a wire delimiter`,
			);
		}
		if (!Array.isArray(extensions)) {
			throw new CrustError(
				"bad-request",
				`${command}: filters[${index}].extensions must be an array of strings`,
			);
		}
		for (let at = 0; at < extensions.length; at++) {
			const extension: unknown = extensions[at];
			if (typeof extension !== "string" || extension.trim().length === 0) {
				throw new CrustError(
					"bad-request",
					`${command}: filters[${index}].extensions[${at}] must be a non-empty string`,
				);
			}
			if (FILTER_DELIMITERS.test(extension)) {
				throw new CrustError(
					"bad-request",
					`${command}: filters[${index}].extensions[${at}] contains a wire delimiter`,
				);
			}
		}
	}
	// An unbounded spec used to reach the C builder, where an early return left stale filter entries
	// for comdlg32 to read. Refuse by name before any adapter is called.
	const spec = filterSpec(filters as Parameters<typeof filterSpec>[0]);
	if (spec.length > DIALOG_FILTER_SPEC_MAX_UNITS) {
		throw new CrustError("bad-request", `${command}: filters are too long`);
	}
}
