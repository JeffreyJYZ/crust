/** `crust migrate --check [dir]`: read an Electron project, print the report, write nothing. */

import { resolve } from "node:path";

import type { CliOptions } from "../util.ts";
import { fail } from "../util.ts";
import { jsonReport, textReport } from "./report.ts";
import { scanProject } from "./scan.ts";

export interface MigrateOptions extends CliOptions {
	check?: boolean;
	json?: boolean;
}

const NOT_ELECTRON = "not an Electron project";

export async function migrate(options: MigrateOptions): Promise<number> {
	const dir = resolve(options.dir);
	const result = await scanProject(dir);
	if (result.kind === "refused") return fail("migrate", result.refusal ?? "refused");
	if (result.kind === "not-electron") return fail("migrate", NOT_ELECTRON);
	if (options.json === true) console.log(jsonReport(result, process.platform));
	else for (const line of textReport(dir, result, process.platform)) console.log(line);
	return 0;
}
