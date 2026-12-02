/**
 * `crust:theme` — the appearance a page should render in, and the override that outranks the system. `current()` reports what the app draws in now and whether that came from the system or from a page; `set` and `reset` change it and push `theme:changed`, so a page that already rendered follows without polling.
 * The appearance is read back from the adapter after every change, so the answer is what the app shows rather than an echo of the argument, and `source` says whether a page asked for it.
 */

import { CrustError } from "../bridge/errors";
import { definePlugin, type NotImplemented, notImplemented, type PluginContext } from "./define";
import type {
	Appearance,
	AppearancePreference,
	ThemeAdapter,
	ThemeFailure,
	ThemePlugin,
	ThemeState,
} from "./theme-types";
import { THEME_CHANGED } from "./theme-types";

export type {
	Appearance,
	AppearancePreference,
	AppearanceSource,
	ThemeAdapter,
	ThemeFailure,
	ThemePlugin,
	ThemeState,
} from "./theme-types";
export { THEME_CHANGED } from "./theme-types";

function isPreference(value: unknown): value is AppearancePreference {
	return value === "light" || value === "dark" || value === "system";
}

/** A refused AppKit call is a typed failure, not a rejected invoke. */
function failureOf(error: unknown): ThemeFailure {
	return {
		ok: false,
		code: "handler-error",
		message: error instanceof Error ? error.message : String(error),
	};
}

export function createThemePlugin(adapter?: ThemeAdapter): ThemePlugin {
	const native = adapter;
	/** The appearance a page chose; `undefined` means the system's own. */
	let override: Appearance | undefined;

	const missing = (command: string): NotImplemented =>
		notImplemented(
			`theme.${command} needs -[NSApplication setAppearance:] and +[NSAppearance appearanceNamed:], which only AppKit provides. Pass a ThemeAdapter to createThemePlugin on a platform that has none.`,
			"NSAppearance",
		);

	const state = (target: ThemeAdapter, active: Appearance | undefined): ThemeState => ({
		ok: true,
		appearance: target.current(),
		source: active === undefined ? "system" : "override",
	});

	const publish = (ctx: PluginContext | undefined, next: ThemeState): ThemeState => {
		ctx?.emit(THEME_CHANGED, {
			appearance: next.appearance,
			source: next.source,
		});
		return next;
	};

	/** Apply through the adapter and read the state back; a refusal becomes a typed failure. */
	const apply = (
		target: ThemeAdapter,
		appearance: AppearancePreference,
		ctx: PluginContext | undefined,
	): ThemeState | ThemeFailure => {
		try {
			target.set(appearance);
			const wanted = appearance === "system" ? undefined : appearance;
			// Read back before committing the flag: if the native read refuses, `set` answers a typed
			// failure and leaves `override` describing what the app still draws, not what was asked.
			const next = state(target, wanted);
			override = wanted;
			return publish(ctx, next);
		} catch (error) {
			return failureOf(error);
		}
	};

	return definePlugin({
		name: "theme",
		native: { requires: "NSAppearance", available: native !== undefined },
		commands: {
			/** What the app draws in now, and whether a page asked for it. */
			current: (): ThemeState | ThemeFailure | NotImplemented => {
				if (!native) return missing("current");
				try {
					return state(native, override);
				} catch (error) {
					return failureOf(error);
				}
			},
			/** Apply an appearance and tell every page; the state is read back from the app. */
			set: (
				args: { appearance: AppearancePreference },
				ctx: PluginContext,
			): ThemeState | ThemeFailure | NotImplemented => {
				if (!native) return missing("set");
				const appearance = args?.appearance;
				if (!isPreference(appearance)) {
					throw new CrustError(
						"bad-request",
						'theme.set: "appearance" must be "light", "dark" or "system"',
					);
				}
				return apply(native, appearance, ctx);
			},
			/** Hand the choice back to the system, which is what `set({ appearance: "system" })` does. */
			reset: (
				_args?: unknown,
				ctx?: PluginContext,
			): ThemeState | ThemeFailure | NotImplemented => {
				if (!native) return missing("reset");
				return apply(native, "system", ctx);
			},
		},
	});
}

/** The default registration: no AppKit, so every command answers honestly. */
export const themePlugin = createThemePlugin();
