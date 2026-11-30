/**
 * Build-time half of the shim lookup. The runtime loader's order is
 * `beside-executable → dist/native → compile`; a build has no bundle to inspect yet,
 * so it starts at the loader's second candidate and extends downward:
 *
 *   dist/native/<name>  →  ~/.cache/crust/native/<tag>/<name>  →  release asset  →  none
 *
 * `none` is today's behaviour: the app ships the shim C source and compiles at launch.
 * Every failure below is a fallback, never a build failure — a user with no toolchain
 * and no network must still get the same app they got before prebuilt shims existed.
 */
import { stat } from "node:fs/promises";
import { join } from "node:path";
import {
	cachedAssetUsable,
	fetchShimAsset,
	NativeFetchError,
	verifyAsset,
	writeCachedAsset,
	type NativeFetcher,
} from "./native-cache.ts";
import { nativeCacheMetaPath, nativeCachePath, shimLibraryName } from "./native.ts";
import { CLI_VERSION, projectCrustPin } from "./native-pin.ts";
import { assertFreshDistNative } from "./native-stale.ts";

export interface ResolveNativeDeps {
	projectDir: string;
	outDir: string;
	/** Running CLI version, used when the app has no release pin. */
	version?: string;
	platform?: NodeJS.Platform;
	arch?: string;
	/** Overridable so a test never fetches and never touches the real cache. */
	fetcher?: NativeFetcher;
	cacheRoot?: string;
	/** One line naming a fetch failure; silent by default. */
	print?: (line: string) => void;
	/** Overridable so a staleness test uses a temp source tree, never the real shim sources. */
	shimSourceDir?: string;
}

export type NativeSource = "dist" | "cached" | "fetched" | "none";

export interface NativeResolution {
	path?: string;
	source: NativeSource;
	/** Exact build-summary line, printed by `crust build`. */
	summary: string;
	reason?: string;
}

const none = (extra = ""): NativeResolution => ({
	source: "none",
	summary: `native: compiled at launch (no artefact)${extra}`,
});

async function isFile(path: string): Promise<boolean> {
	return (await stat(path).catch(() => undefined))?.isFile() === true;
}

/**
 * Resolve one library for one build. A `link:` pin stops after `dist/native`: a
 * checkout has no release to fetch, so a cache from some other crust build must
 * not silently become this app's prebuilt shim.
 */
export async function resolveNativeLibrary(deps: ResolveNativeDeps): Promise<NativeResolution> {
	const platform = deps.platform ?? process.platform;
	const arch = deps.arch ?? process.arch;
	const name = shimLibraryName(platform, arch);
	if (name === undefined) return none();

	const pin = await projectCrustPin(deps.projectDir, deps.version ?? CLI_VERSION);
	const dist = join(deps.outDir, "native", name);
	if (await isFile(dist)) {
		// The developer override is the only artefact that can predate the checkout's shim
		// sources. Refuse it before an app is bundled with a library built from older C.
		await assertFreshDistNative({
			artefact: dist,
			...(deps.shimSourceDir === undefined ? {} : { sourceDir: deps.shimSourceDir }),
			...(deps.print === undefined ? {} : { print: deps.print }),
		});
		const note = pin.kind === "link" ? " (link: checkout, no release to fetch)" : "";
		return {
			path: dist,
			source: "dist",
			summary: `native: dist/native (developer override)${note}`,
		};
	}
	if (pin.kind === "link") return none(" — link: checkout, no release to fetch");

	const tag = pin.tag;
	const cachePath = nativeCachePath(tag, name, deps.cacheRoot);
	const metaPath = nativeCacheMetaPath(tag, name, deps.cacheRoot);
	if (await cachedAssetUsable(cachePath, metaPath)) {
		return { path: cachePath, source: "cached", summary: "native: cached" };
	}

	try {
		const asset = await (deps.fetcher ?? fetchShimAsset)({ tag, name });
		const reason = verifyAsset(asset);
		if (reason !== undefined) throw new NativeFetchError(reason);
		await writeCachedAsset(cachePath, metaPath, asset, tag);
		return {
			path: cachePath,
			source: "fetched",
			summary: `native: fetched ${tag} (${platform}-${arch})`,
		};
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		deps.print?.(`native: fetch failed — ${reason}; falling back`);
		return { ...none(), reason };
	}
}
