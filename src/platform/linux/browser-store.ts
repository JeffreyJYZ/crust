/** The surface store and its close-path teardown, so the adapter does not own that plumbing. */
import { SurfaceStore } from "@/plugins/browser-surfaces";
import { registerBrowserRelease } from "../browser-owner-registry.ts";
import type { NavigationDecisions } from "./browser-navigation.ts";
import type { LinuxBrowserPorts } from "./browser-ports.ts";
import { linuxReleasePort } from "./browser-release.ts";

export function linuxBrowserStore(port: () => LinuxBrowserPorts, decisions: NavigationDecisions) {
	const store = new SurfaceStore<bigint>();
	const release = linuxReleasePort(port, decisions);
	registerBrowserRelease((owner) => store.releaseOwner(owner, release));
	return { store, release };
}
