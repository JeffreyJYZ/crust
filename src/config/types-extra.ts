/** Smaller config sections, split out to keep `types.ts` under the 200-line cap. */

/**
 * `crust:browser`, the `http(s)` origins an embedded surface may load. Absent still registers the
 * plugin, with nothing allowed, so no URL loads until one is named here.
 */
export interface BrowserConfig {
	/** An origin is scheme and host only: `https://example.com`, never a path. */
	origins?: string[];
	/**
	 * Entry document served instead of a refusal when a client-side route asks for a path the
	 * bundle does not hold. A path relative to the asset directory, e.g. `"index.html"`; only a
	 * request that accepts `text/html` gets it, so a missing asset stays a named 404. Absent or
	 * `null` is strict serving, which is every app that never asks for this.
	 */
	spaFallback?: string | null;
}

/** Names the single-instance lock so a probe can run beside the user's copy of the app. */
export interface SingleInstanceConfig {
	/** A single file-name token; overrides the app-id-and-project-derived default. */
	id?: string;
}

/** What `crust:sidecar` may inherit; the binaries themselves come from `build.sidecars`. */
export interface SidecarConfig {
	/** Extra runtime variable names copied into a spawned sidecar's explicit environment. */
	envPassthrough?: string[];
}

/** `crust:preview`, the embedded panel's default size in points. Absent still registers it. */
export interface PreviewConfig {
	width?: number;
	height?: number;
}

/** What `crust:fs` may touch. Absent means no restriction, which is every app that never configures it. */
export interface FsConfig {
	/** Absolute path prefixes every `fs` command must resolve inside. */
	scope?: string[];
}

/**
 * The framework's own structured log. Absent means the defaults: `info`, files only, `logs/`, three
 * generations of 5 MiB. `crust dev` streams every written record to the terminal but no longer
 * raises the level; `--log-level` then `CRUST_LOG` beat this key, which beats the default.
 */
export interface LoggingConfig {
	/** Minimum level written: `trace | debug | info | warn | error`. */
	level?: "trace" | "debug" | "info" | "warn" | "error";
	/** Mirror warn and above to stderr. In `crust dev`, every written record does. */
	console?: boolean;
	/** Directory under the app data root, relative. Defaults to `logs`. */
	dir?: string;
	/** `app.jsonl` archives kept. Defaults to 3. */
	generations?: number;
	/** Live-file size that starts a rotation. Defaults to 5 MiB. */
	maxBytes?: number;
}
