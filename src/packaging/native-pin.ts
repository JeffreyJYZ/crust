/**
 * Which crust release an app is built against. Only a `github:JeffreyJYZ/crust#vX.Y.Z`
 * pin names a release to fetch; a `link:`/`file:` pin is a checkout, where the only
 * trustworthy artefact is the developer's own `dist/native/`. Anything else (no
 * dependency, a workspace range) falls back to the version of the CLI doing the build.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import packageJson from "../../package.json";
import { releaseTag } from "./native.ts";

/** The CLI's own version, used when the app does not pin a release. */
export const CLI_VERSION: string = packageJson.version;

export type CrustPin =
	/** `github:JeffreyJYZ/crust#v0.2.26` — fetch this tag's release asset. */
	| { kind: "tag"; tag: string }
	/** `link:../crust` — a checkout, so `dist/native` only and no release to fetch. */
	| { kind: "link" }
	/** No usable pin; use the running CLI's version. */
	| { kind: "cli"; tag: string };

const TAG = /^github:JeffreyJYZ\/crust#(v?\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)$/;
const LOCAL = /^(?:link|file|workspace):/;

/** Parse one dependency specifier. Exported so the three outcomes are testable on their own. */
export function parseCrustPin(spec: unknown, cliVersion: string = CLI_VERSION): CrustPin {
	if (typeof spec !== "string") return { kind: "cli", tag: releaseTag(cliVersion) };
	const match = TAG.exec(spec.trim());
	if (match) return { kind: "tag", tag: releaseTag(match[1]!) };
	if (LOCAL.test(spec.trim())) return { kind: "link" };
	return { kind: "cli", tag: releaseTag(cliVersion) };
}

/**
 * Read the pin from the app's own manifest, not from `node_modules`: an installed
 * copy reports its resolved version but loses the `link:` distinction that decides
 * whether there is a release to fetch at all.
 */
export async function projectCrustPin(
	projectDir: string,
	cliVersion: string = CLI_VERSION,
): Promise<CrustPin> {
	const manifest = await readFile(join(projectDir, "package.json"), "utf8").catch(
		() => undefined,
	);
	if (manifest === undefined) return { kind: "cli", tag: releaseTag(cliVersion) };
	let parsed: Record<string, unknown>;
	try {
		parsed = JSON.parse(manifest) as Record<string, unknown>;
	} catch {
		return { kind: "cli", tag: releaseTag(cliVersion) };
	}
	for (const field of [
		"dependencies",
		"devDependencies",
		"peerDependencies",
		"optionalDependencies",
	]) {
		const group = parsed[field];
		if (group === null || typeof group !== "object") continue;
		const spec = (group as Record<string, unknown>).crust;
		if (typeof spec === "string") return parseCrustPin(spec, cliVersion);
	}
	return { kind: "cli", tag: releaseTag(cliVersion) };
}
