/**
 * Network and disk half of the build-time shim lookup. Kept apart from resolution
 * so the decision order stays readable and every I/O seam can be stubbed in a test.
 */
import { createHash, randomUUID } from "node:crypto";
import { chmod, mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

const RELEASES = "https://api.github.com/repos/JeffreyJYZ/crust/releases/tags";
/** An offline build must fall back in seconds, not hang on a stalled connection. */
const FETCH_TIMEOUT_MS = 10_000;

/** A fetch attempt that failed; the reason is printed once and the build continues. */
export class NativeFetchError extends Error {}

/** What a fetcher must hand back. Tests stub this; no test touches the network. */
export interface NativeAsset {
	name: string;
	/** Expected byte count from the release asset metadata. */
	size: number;
	/** GitHub exposes `sha256:<hex>` on release assets; older releases omit it. */
	digest?: string;
	bytes: Uint8Array;
}

export type NativeFetcher = (args: { tag: string; name: string }) => Promise<NativeAsset>;

interface ReleaseAsset {
	name: string;
	size: number;
	digest?: string | null;
	browser_download_url: string;
}

/** The real fetcher: read asset metadata, download, hand back bytes for verification. */
export const fetchShimAsset: NativeFetcher = async ({ tag, name }) => {
	const metaUrl = `${RELEASES}/${encodeURIComponent(tag)}`;
	const metaResponse = await fetch(metaUrl, {
		headers: { Accept: "application/vnd.github+json", "User-Agent": "crust-native-fetch" },
		signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
	});
	if (!metaResponse.ok)
		throw new NativeFetchError(`release ${tag} lookup answered HTTP ${metaResponse.status}`);
	const release = (await metaResponse.json()) as { assets?: ReleaseAsset[] };
	const asset = release.assets?.find((entry) => entry.name === name);
	if (asset === undefined) throw new NativeFetchError(`release ${tag} has no asset ${name}`);
	const response = await fetch(asset.browser_download_url, {
		headers: { "User-Agent": "crust-native-fetch" },
		signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
	});
	if (!response.ok)
		throw new NativeFetchError(`downloading ${name} answered HTTP ${response.status}`);
	return {
		name,
		size: asset.size,
		...(asset.digest ? { digest: asset.digest } : {}),
		bytes: new Uint8Array(await response.arrayBuffer()),
	};
};

/** Size always; digest when the release API supplied one. Returns a reason, or undefined. */
export function verifyAsset(asset: NativeAsset): string | undefined {
	if (asset.bytes.byteLength !== asset.size)
		return `${asset.name} is ${asset.bytes.byteLength} bytes, release says ${asset.size}`;
	if (asset.digest?.startsWith("sha256:")) {
		const expected = asset.digest.slice("sha256:".length).toLowerCase();
		const actual = createHash("sha256").update(asset.bytes).digest("hex");
		if (actual !== expected) return `${asset.name} sha256 does not match the release digest`;
	}
	return undefined;
}

interface CacheMeta {
	size: number;
	digest?: string;
	tag: string;
}

/** A cached file is reused only when its own sidecar still matches it — no network needed. */
export async function cachedAssetUsable(path: string, metaPath: string): Promise<boolean> {
	const [info, raw] = await Promise.all([
		stat(path).catch(() => undefined),
		readFile(metaPath, "utf8").catch(() => undefined),
	]);
	if (!info?.isFile() || raw === undefined) return false;
	let meta: CacheMeta;
	try {
		meta = JSON.parse(raw) as CacheMeta;
	} catch {
		return false;
	}
	if (meta.size !== info.size) return false;
	if (meta.digest?.startsWith("sha256:")) {
		const bytes = await readFile(path);
		const actual = createHash("sha256").update(bytes).digest("hex");
		if (actual !== meta.digest.slice("sha256:".length).toLowerCase()) return false;
	}
	return true;
}

/** Publish bytes and metadata by rename, so an interrupted write is never a cache hit. */
export async function writeCachedAsset(
	path: string,
	metaPath: string,
	asset: NativeAsset,
	tag: string,
): Promise<void> {
	await mkdir(dirname(path), { recursive: true, mode: 0o700 });
	const tmp = `${path}.${randomUUID()}`;
	const metaTmp = `${metaPath}.${randomUUID()}`;
	const meta: CacheMeta = {
		size: asset.bytes.byteLength,
		...(asset.digest ? { digest: asset.digest } : {}),
		tag,
	};
	await writeFile(tmp, asset.bytes, { mode: 0o600 });
	await writeFile(metaTmp, JSON.stringify(meta), { mode: 0o600 });
	await chmod(tmp, 0o600);
	await rename(tmp, path);
	await rename(metaTmp, metaPath);
}
