/**
 * The two gates every load passes before it reaches any native call: `http(s)` only, and only an
 * origin the app named in `browser.origins` — or the origin the calling document was served from,
 * when the list names the literal `"self"`.
 *
 * An origin is scheme, host and port — never a path. Comparing `url.origin` is what keeps
 * `https://example.com.evil.test` and `https://example.com:8443` out of a list that named
 * `https://example.com`; a prefix check answers both wrongly. Config validation refuses a path in
 * an entry, and this module re-normalises anyway because a config can arrive from an extension.
 *
 * A relative URL resolves against the validated origin *before* the origin check, so the
 * resolution is part of the decision rather than after it: `//evil.test/x` and a backslash both
 * resolve to another host and are refused by the same compare, never admitted and filtered later.
 */
import type { BrowserConfig } from "@/config";
import type { BrowserFailure } from "./browser-types";

/** The scheme+host+port form of an `http(s)` URL, or undefined for anything else. */
export function originOf(value: string): string | undefined {
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		return undefined;
	}
	if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
	if (url.hostname.length === 0) return undefined;
	return url.origin;
}

/** Whether a config entry is the literal `"self"`. */
function isSelf(entry: string): boolean {
	return entry.trim() === "self";
}

/** A resolved absolute http(s) URL, with the origin it carries. */
export interface Resolved {
	readonly url: string;
	readonly origin: string;
}

export type Resolution = { ok: true; value: Resolved } | { ok: false; failure: BrowserFailure };

/** The allow list, normalised once at construction so every later check is a string compare. */
export interface OriginPolicy {
	readonly origins: readonly string[];
	/** Whether the config named the literal `"self"`. */
	readonly self: boolean;
	/** Resolve a URL against the validated origin, then check it. */
	resolve(url: string, command: string, origin?: string): Resolution;
	/** Refuse a URL before a native call; `command` names the command in the message. */
	refusal(url: string, command: string, origin?: string): BrowserFailure | undefined;
}

export function originPolicy(config?: BrowserConfig): OriginPolicy {
	const entries = config?.origins ?? [];
	const self = entries.some(isSelf);
	const origins = entries
		.filter((entry) => !isSelf(entry))
		.map((entry) => originOf(entry))
		.filter((entry): entry is string => entry !== undefined);
	const allowed = [...origins, ...(self ? ["self"] : [])].join(", ") || "none";

	const resolve = (url: string, command: string, origin?: string): Resolution => {
		const absolute = resolveUrl(url, origin);
		const resolvedOrigin = absolute === undefined ? undefined : originOf(absolute);
		if (absolute === undefined || resolvedOrigin === undefined) {
			return {
				ok: false,
				failure: {
					ok: false,
					code: "bad-request",
					message:
						`browser.${command}: ${JSON.stringify(url)} is not an http(s) URL; ` +
						"the embedded surface loads http and https only",
				},
			};
		}
		// `"self"` matches only the validated origin the document was served from. A second
		// origin, a different port or a lookalike host is a different string and is refused.
		const originKey = origin === undefined ? undefined : originOf(origin);
		const permitted =
			origins.includes(resolvedOrigin) ||
			(self && originKey !== undefined && resolvedOrigin === originKey);
		if (!permitted) {
			return {
				ok: false,
				failure: {
					ok: false,
					code: "bad-request",
					message:
						`browser.${command}: origin ${resolvedOrigin} is not in browser.origins ` +
						`(allowed: ${allowed})`,
				},
			};
		}
		return { ok: true, value: { url: absolute, origin: resolvedOrigin } };
	};

	return {
		origins,
		self,
		resolve,
		refusal(url, command, origin) {
			const answer = resolve(url, command, origin);
			return answer.ok ? undefined : answer.failure;
		},
	};
}

/**
 * An absolute http(s) URL, or the relative URL resolved against the validated origin.
 *
 * A value that already carries a scheme is returned unchanged for the origin check to judge — a
 * non-http scheme (`file:`, `data:`, `javascript:`) has no origin here and is refused there. A
 * network-path reference (`//host`, `\\host`) is refused outright: it names another host. A
 * relative URL with no validated origin cannot be resolved and is undefined.
 */
function resolveUrl(url: string, origin: string | undefined): string | undefined {
	const trimmed = url.trim();
	if (originOf(trimmed) !== undefined) return trimmed;
	if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return trimmed;
	if (origin === undefined) return undefined;
	if (trimmed.startsWith("//") || trimmed.startsWith("\\\\")) return undefined;
	try {
		return new URL(trimmed, origin).toString();
	} catch {
		return undefined;
	}
}