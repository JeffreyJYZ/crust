/** The one teardown path the Linux store uses from `mine`, `close` and the window-close path. */
import type { Surface } from "@/plugins/browser-surfaces";
import type { NavigationDecisions } from "./browser-navigation.ts";
import type { LinuxBrowserPorts } from "./browser-ports.ts";

export function linuxReleasePort(port: () => LinuxBrowserPorts, decisions: NavigationDecisions) {
	return {
		windowOpen: (label: string) => port().windowOpen(label),
		instanceOpen: (instance: bigint) => port().instanceOpen?.(instance) ?? true,
		release: (surface: Surface<bigint>) => {
			decisions.delete(surface.label);
			port().close(surface.web);
		},
	};
}
