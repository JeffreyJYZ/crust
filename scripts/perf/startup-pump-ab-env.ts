/**
 * The pump A/B driver's env and load gate, pure so a test can prove it without
 * launching: an invalid dial or ceiling value refuses by name, and every
 * launch's load is judged against the ceiling in `launchOnce`.
 */
import { MAX_LOAD, MAX_LOAD_ENV, REFUSED_EXIT } from "./startup-budget-summary.ts";

export { REFUSED_EXIT };

/** The dial env names the product reads, spelled exactly as `platform.ts` reads them. */
export const DIAL_ENV_NAMES = ["CRUST_DEFER_FIRST_PUMP_TICK", "CRUST_FAST_BOOT_PUMP"] as const;

/**
 * An inherited dial value other than exactly `1` refuses by name. The driver
 * writes `1` or deletes per cell, so an inherited `true` or `yes` can only be
 * a manual rerun expecting it to mean on, which the product reads as off.
 */
export function dialEnvRefusal(env: Record<string, string | undefined>): string | undefined {
	for (const name of DIAL_ENV_NAMES) {
		const value = env[name];
		if (value !== undefined && value !== "1") {
			return (
				`startup-pump-ab: REFUSED env ${name}=${JSON.stringify(value)}: ` +
				`only "1" or unset is valid here; any other value reads as off in the product ` +
				"and would silently mean control, so unset it and rerun"
			);
		}
	}
	return undefined;
}

/** The load ceiling: `STARTUP_BUDGET_MAX_LOAD`, or `MAX_LOAD` when unset. Invalid refuses. */
export function loadCeiling(env: Record<string, string | undefined> = process.env): number {
	const raw = env[MAX_LOAD_ENV];
	if (raw === undefined) return MAX_LOAD;
	const value = Number(raw);
	if (raw.trim() === "" || !Number.isFinite(value) || value < 0) {
		throw new Error(
			`startup-pump-ab: REFUSED env ${MAX_LOAD_ENV}=${JSON.stringify(raw)}: ` +
				"not a non-negative number, so no ceiling was applied silently; fix it or unset it",
		);
	}
	return value;
}

/** Every env refusal the driver applies before its first launch, dials and ceiling together. */
export function envRefusal(env: Record<string, string | undefined>): string | undefined {
	const dial = dialEnvRefusal(env);
	if (dial !== undefined) return dial;
	try {
		loadCeiling(env);
	} catch (error) {
		return error instanceof Error ? error.message : String(error);
	}
	return undefined;
}

/** The refusal for one launch sampled over the ceiling, or undefined within it. */
export function loadRefusal(load: number, ceiling: number, where: string): string | undefined {
	if (load <= ceiling) return undefined;
	return (
		`startup-pump-ab: REFUSED ${where}: load ${load.toFixed(2)} over the ${ceiling} ceiling; ` +
		"this launch is not measured and the run gets no verdict"
	);
}
