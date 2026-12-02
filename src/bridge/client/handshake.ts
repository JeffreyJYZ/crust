/**
 * Readiness settlement, split out of `installCrust` for the 200-line cap. The factory is injected
 * as source, so it closes only over its arguments — never over module scope. That is why the
 * transient-status test is inline: a module helper would arrive undefined in the page.
 */

/** The one callback the invoke half needs to report an HTTP exchange. */
export type HandshakeSink = (status: number, reason?: string) => void;

export function installHandshake(
	resolve: () => void,
	reject: (reason?: unknown) => void,
): HandshakeSink {
	let handshaken = false;
	// Only a completed 2xx exchange is readiness. A 4xx is the bridge refusing this page — a stale
	// token, a bad origin, no route — and rejects with its status and reason, so the page can tell a
	// refusal from "no bridge". A 5xx is a handler that threw; the bridge is reachable, so it counts.
	return (status: number, reason?: string) => {
		if (handshaken) return;
		// A transient refusal settles nothing: the caller retries and the next exchange decides.
		// Without this, one 429 while another window held the whole bridge rejected `ready` forever
		// and the window received no events (8.1.1). 408 and 503 are the same class.
		if (status === 408 || status === 429 || status === 503) return;
		handshaken = true;
		if (status < 400 || status >= 500) {
			resolve();
			return;
		}
		const error = new Error(
			`crust: bridge refused (${status})${reason ? `: ${reason}` : ""}`,
		) as Error & { name: string; code: string; status: number; auth: boolean };
		error.name = "CrustInvokeError";
		error.code = "bridge-refused";
		error.status = status;
		// A 401 means this document's credential is gone — revoked with its window, or never valid.
		// That is the one refusal a page cannot recover from in place, and it is the one an app must
		// be able to SEE: a blank window with a rejected promise reports nothing (8.5.3). The flag is
		// here so a caller branches on `error.auth` instead of matching a status number.
		error.auth = status === 401;
		reject(error);
	};
}
