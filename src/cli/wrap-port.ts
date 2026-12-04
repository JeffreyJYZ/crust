/**
 * The stable loopback port an offline bundle is served on.
 *
 * `browser.origins` is config-time, so the surface origin cannot be the bridge's port: the bridge
 * walks upward when its preferred port is taken, and an origin that moves is an origin outside the
 * allowlist. So an offline app gets its own port, derived from the app id, and a taken port is a
 * refusal rather than a silent move — a moved port would authorise nothing.
 */

/** The band sits above the bridge's own 45000-48999, so the two never collide. */
export const SITE_PORT_BASE = 49_000;

/** How many ports the derivation spreads over. */
export const SITE_PORT_SPAN = 1_000;

/** The app id a scaffold writes, from the package name the config substitutes. */
export function appIdFor(packageName: string): string {
	return `app.crust.${packageName}`;
}

/** A stable port for an app id, in the site band. Same FNV-1a shape as the bridge's own. */
export function sitePortFor(appId: string): number {
	let hash = 2166136261;
	for (let index = 0; index < appId.length; index++) {
		hash ^= appId.charCodeAt(index);
		hash = Math.imul(hash, 16777619);
	}
	return SITE_PORT_BASE + ((hash >>> 0) % SITE_PORT_SPAN);
}

/** The loopback host the bundle server binds and the surface origin names. */
export const SITE_HOST = "localhost";

/** The origin the surface loads, and the only entry `browser.origins` needs. */
export function siteOrigin(port: number): string {
	return `http://${SITE_HOST}:${port}`;
}

/**
 * Whether `port` can be bound on loopback right now, and a refusal naming the port when it cannot.
 *
 * The probe binds and immediately releases, so nothing is left listening; a refusal is the answer
 * the caller prints, because moving to another port would put the surface outside the allowlist.
 */
export async function sitePortRefusal(port: number): Promise<string | undefined> {
	try {
		const server = Bun.serve({
			port,
			hostname: SITE_HOST,
			fetch: () => new Response(""),
		});
		server.stop(true);
		return undefined;
	} catch (caught) {
		const reason = caught instanceof Error ? caught.message : String(caught);
		return (
			`port ${port} is taken (${reason}) — an offline app must load its bundle from a ` +
			"fixed origin, so the port cannot move without leaving browser.origins. Free it " +
			`(\`lsof -nP -iTCP:${port}\`) or pass --name to derive a different one`
		);
	}
}