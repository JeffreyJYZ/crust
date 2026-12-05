/**
 * The environment half of `crust doctor`: platform, runtime, the macOS floor, and the config, or the single file that needs none. Reported in the order it happens, so platform comes before config: a Linux box never reaches the config reader.
 */

import { readdir } from "node:fs/promises";
import { extname, relative, resolve } from "node:path";
import { findConfig, loadConfig, type CrustConfig } from "@/config";
import { detectSingle, type SingleApp, type SingleDetection, SINGLE_EXTENSIONS } from "@/single";
import { resolveBackendEntry, type CliOptions } from "../util.ts";
import { type Check, inline, shellOutput, type Status, versionAtLeast } from "./check.ts";
import type { LibraryProbe } from "@/platform/linux/preflight.ts";
import type { WindowsRuntimeReport } from "@/platform/windows/preflight.ts";
import {
	linuxRuntimeChecks,
	platformCheck,
	windowsRuntimeChecks,
	type PlatformChecksDeps,
} from "./platform-checks.ts";

export interface EnvironmentDeps extends PlatformChecksDeps {
	osVersion?: string;
	skipOsVersion?: boolean;
	bunWhich?: (name: string) => string | null | undefined;
}

export interface Environment {
	checks: Check[];
	config?: CrustConfig;
	single?: SingleApp;
}

function isPageFile(value: string | undefined): boolean {
	return value !== undefined && SINGLE_EXTENSIONS.has(extname(value).toLowerCase());
}

async function solePageFile(dir: string): Promise<string | undefined> {
	const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
	const pages = entries
		.filter(
			(entry) => entry.isFile() && SINGLE_EXTENSIONS.has(extname(entry.name).toLowerCase()),
		)
		.map((entry) => entry.name);
	return pages.length === 1 ? pages[0] : undefined;
}

async function detectConfiglessSingle(options: CliOptions): Promise<SingleDetection | undefined> {
	const backend = await resolveBackendEntry(options.dir, options.entry);
	const hinted = options.single ?? (isPageFile(options.entry) ? options.entry : undefined);
	if (hinted === undefined && backend !== undefined) return undefined;
	const file = hinted ?? (await solePageFile(options.dir));
	if (file === undefined) return undefined;
	return await detectSingle({ single: file, dir: options.dir });
}

export function bunCheck(
	which: (name: string) => string | null | undefined = (name) => Bun.which(name),
): Check {
	const path = which("bun");
	if (path === null || path === undefined || path === "") {
		return {
			name: "bun",
			status: "fail",
			detail: "bun is not on PATH, crust build spawns it; install bun or add it to PATH",
		};
	}
	return { name: "bun", status: "ok", detail: `bun ${Bun.version} at ${path}` };
}

export {
	linuxRuntimeChecks as linuxRuntimeChecks,
	platformCheck as platformCheck,
	windowsRuntimeChecks as windowsRuntimeChecks,
} from "./platform-checks.ts";
export type { PlatformChecksDeps } from "./platform-checks.ts";

export async function checkEnvironment(
	options: CliOptions,
	deps: EnvironmentDeps = {},
): Promise<Environment> {
	const checks: Check[] = [];
	const push = (name: string, status: Status, detail: string): void => {
		checks.push({ name, status, detail });
	};

	const platform = deps.platform ?? process.platform;
	const arch = deps.arch ?? process.arch;

	const pc = platformCheck(platform, arch);
	push(pc.name, pc.status, pc.detail);

	const runtime = bunCheck(deps.bunWhich ?? ((name) => Bun.which(name)));
	checks.push(runtime);

	let osVersion: string | undefined;
	if (platform === "darwin") {
		osVersion =
			deps.osVersion !== undefined
				? deps.osVersion
				: deps.skipOsVersion
					? undefined
					: await shellOutput(["sw_vers", "-productVersion"]);
	}

	if (platform === "linux") {
		checks.push(...linuxRuntimeChecks(deps));
	} else if (platform === "win32") {
		checks.push(...windowsRuntimeChecks(deps));
	}

	let config: CrustConfig | undefined;
	let single: SingleApp | undefined;
	let singleProblem: string | undefined;
	try {
		const loaded = await loadConfig({ dir: options.dir, configPath: options.config });
		config = loaded.config;
		push("config", "ok", loaded.path);
	} catch (error) {
		const text = error instanceof Error ? error.message : String(error);
		const absent =
			options.config === undefined && (await findConfig(options.dir)) === undefined;
		if (absent) {
			const detected = await detectConfiglessSingle(options);
			if (detected?.kind === "app") {
				single = detected.app;
				push(
					"config",
					"note",
					`none, a single file needs no config: crust dev ${relative(resolve(options.dir), detected.app.file)}`,
				);
			} else if (detected?.kind === "error") {
				singleProblem = detected.message;
			}
		}
		if (!single) {
			push(
				"config",
				"fail",
				`${inline(text)}${singleProblem ? ` (${singleProblem})` : ""}, fix the key named above, run \`crust init\` for a new project, ` +
					"or use single-file mode (`crust dev <file>`, which needs no config)",
			);
		}
	}

	if (platform === "darwin" && config && osVersion) {
		const minimum = config.build?.minimumSystemVersion;
		if (!minimum) {
			push("macos", "ok", `${osVersion} (no minimumSystemVersion set)`);
		} else {
			push(
				"macos",
				versionAtLeast(osVersion, minimum) ? "ok" : "fail",
				`${osVersion}, build wants ≥ ${minimum}`,
			);
		}
	}

	return { checks, config, single };
}
