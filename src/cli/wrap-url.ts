/**
 * What `crust wrap` accepts as a URL and as a name, kept apart from the command so both are testable
 * without a network or a filesystem.
 *
 * The two rules that exist for a reason rather than for tidiness:
 *
 * - **The origin written into `browser.origins` carries no path.** `config/validate-features.ts:33`
 *   compares an origin against a load's origin, so `https://x.com/news` in that list authorises
 *   nothing while reading as though it did — and the validator refuses it. The wrapped *URL* keeps
 *   its path; only the origin entry is reduced.
 * - **A name is refused, never sanitised.** Silently turning `a/b` into `a-b` writes a directory the
 *   user did not ask for, and a bundle name is what a user sees in the menu bar and on disk.
 */

/** The only schemes a wrapped page may load. */
export const ACCEPTED_SCHEMES = ["http:", "https:"] as const;

/** A bare host is accepted and read as this. */
export const DEFAULT_SCHEME = "https:";

export interface WrappedUrl {
	/** The full page URL, path and query kept. */
	url: string;
	/** Scheme, host and port only — what `browser.origins` takes. */
	origin: string;
	/** Host, with the port when there is one. Used as the fallback name. */
	host: string;
}

export type UrlParse = { ok: true; value: WrappedUrl } | { ok: false; message: string };

/** A scheme is a letter followed by letters, digits, `+`, `-` or `.`, then a colon. */
const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/;

/**
 * A wrapped page URL into the three forms the scaffold needs, or a refusal naming what is accepted.
 *
 * A bare host (`news.ycombinator.com`) is accepted and read as `https://news.ycombinator.com`; that
 * is the one convenience, and it is documented in `crust wrap --help` and the plan doc. Anything
 * carrying a scheme must name `http:` or `https:`, so `file:`, `javascript:`, `crust:` and `ftp:`
 * are refused by name rather than normalised into something loadable.
 */
export function parseWrappedUrl(raw: string): UrlParse {
	const trimmed = raw.trim();
	if (trimmed.length === 0) {
		return { ok: false, message: "wrap needs a URL — pass https://example.com" };
	}
	// No scheme at all: the bare-host form. `new URL` would read `example.com:8080` as a scheme.
	const withScheme = SCHEME.test(trimmed) ? trimmed : `${DEFAULT_SCHEME}//${trimmed}`;

	let parsed: URL;
	try {
		parsed = new URL(withScheme);
	} catch {
		return {
			ok: false,
			message: `"${trimmed}" is not a URL — pass http://example.com or https://example.com`,
		};
	}

	const accepted = (ACCEPTED_SCHEMES as readonly string[]).includes(parsed.protocol);
	if (!accepted) {
		return {
			ok: false,
			message:
				`"${trimmed}" is ${parsed.protocol} — wrap accepts ${ACCEPTED_SCHEMES.join(" and ")} ` +
				"only, because an embedded surface loads http(s) and nothing else",
		};
	}
	if (parsed.host.length === 0) {
		return { ok: false, message: `"${trimmed}" has no host — pass http://example.com` };
	}
	// `new URL` keeps credentials in `username`/`password` and drops them from `origin`, so an entry
	// built from `origin` would authorise a load the config never mentions.
	if (parsed.username.length > 0 || parsed.password.length > 0) {
		return {
			ok: false,
			message: `"${trimmed}" carries credentials — wrap accepts none, because browser.origins compares origins and would discard them`,
		};
	}

	return {
		ok: true,
		value: { url: parsed.toString(), origin: parsed.origin, host: parsed.host },
	};
}

/** A name is refused, never rewritten. Returns the refusal, or undefined when the name is usable. */
export function nameRefusal(raw: string): string | undefined {
	const name = raw.trim();
	if (name.length === 0) return "--name needs a value";
	// A separator would make the app directory somewhere other than beside the parent.
	if (name.includes("/") || name.includes("\\")) {
		return `--name "${raw}" contains a path separator — pass a bare name like hn, because wrap writes ./<name> and never sanitises one into a different directory`;
	}
	if (name === "." || name === "..") {
		return `--name "${raw}" is not a directory name — pass a bare name like hn`;
	}
	// Control characters and NUL cannot be a bundle name and would be invisible in a menu bar.
	for (const character of name) {
		const code = character.codePointAt(0) ?? 0;
		if (code < 0x20 || code === 0x7f) {
			return `--name "${raw}" contains a control character — pass a printable name like hn`;
		}
	}
	return undefined;
}

/** The display name a scaffold uses: the given one, else the page title, else the host. */
export function scaffoldName(
	given: string | undefined,
	title: string | undefined,
	host: string,
): string {
	if (typeof given === "string" && given.trim().length > 0) return given.trim();
	if (typeof title === "string" && title.trim().length > 0) return title.trim();
	return host;
}
