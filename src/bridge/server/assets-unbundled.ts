/**
 * The rule that keeps a bundled page out of the document route.
 *
 * A path with no extension usually means a client-side route, and the document is the right answer
 * because the router handles it. A request that presented no token and lives under a directory the
 * app already ships assets from is not a route at all: it is a bundled page that was never fetched,
 * and answering 404 keeps the bridge's token refusal out of a surface that could never satisfy it.
 */
import { hasAssetUnderDirectory } from "./assets.ts";
import type { StartBridgeOptions } from "./types.ts";

export async function isUnbundledPage(
	pathname: string,
	hasToken: boolean,
	options: StartBridgeOptions,
): Promise<boolean> {
	if (hasToken || !pathname.includes("/")) return false;
	return hasAssetUnderDirectory(pathname, options);
}
