/**
 * `crust:window` — create, close, focus, title, list, isOpen, which window this page is (label), the state group (size, position, always-on-top, fullscreen, minimize, maximize), the chrome group (title bar, opacity, pointer) and `capture`, the page's own render as a base64 PNG. `NSWindow` is AppKit and this module owns none: the native half is a parameter, so it works unchanged on a platform with none, and without an adapter every command returns a typed `NotImplemented` naming the selector — never a silent undefined, never a resolved fake.
 * `create` is the one command whose native half is optional (it postdates the other five), so an old adapter still compiles and answers `unknown-adapter`; its macOS implementation is `DarwinPlatform.createWindow`, and this file never grows a second one. The adapter contract carries rules the type cannot: an untracked label throws `WindowAdapterError("unknown-window")` and one already held throws `duplicate-label` rather than replacing the entry — `DarwinPlatform` keeps a closed window addressable, so only it can tell "gone from `list`" from "still in the map". Both become values before the bridge.
 */

import type { BridgePluginContext } from "@/bridge/server/event-scope.ts";
import { logEvent } from "@/logging/logger";
import { windowRecord } from "@/logging/records";
import {
	definePlugin,
	type NotImplemented,
	type PluginContext,
	type PluginDefinition,
} from "./define";
import { failure, invalidLabel, knownWindow, missingWindow, readLabel } from "./window-args.ts";
import { type WindowCaptureCommands, windowCaptureCommands } from "./window-capture.ts";
import { type WindowChromeCommands, windowChromeCommands } from "./window-chrome.ts";
import { createWindowCommand } from "./window-create.ts";
import { labelCommand, type WindowLabelAnswer } from "./window-label.ts";
import { type WindowStateCommands, windowStateCommands } from "./window-state.ts";
import { invalidTitle } from "./window-title.ts";
import type {
	WindowCloseResult,
	WindowCreateArgs,
	WindowCreateResult,
	WindowFailure,
	WindowFocusResult,
	WindowLabelArgs,
	WindowListResult,
	WindowNative,
	WindowOpenResult,
	WindowSetTitleArgs,
	WindowTitleResult,
} from "./window-types.ts";

export {
	WINDOW_LABEL_REQUIRES,
	type WindowLabelAnswer,
	type WindowLabelResult,
} from "./window-label.ts";
export * from "./window-types.ts";

export function createWindowPlugin(adapter?: WindowNative): PluginDefinition<
	"window",
	{
		create: (
			args: WindowCreateArgs,
			ctx?: PluginContext,
		) => WindowCreateResult | WindowFailure | NotImplemented;
		close: (
			args: WindowLabelArgs,
			ctx?: BridgePluginContext,
		) => WindowCloseResult | WindowFailure | NotImplemented;
		focus: (args: WindowLabelArgs) => WindowFocusResult | WindowFailure | NotImplemented;
		setTitle: (args: WindowSetTitleArgs) => WindowTitleResult | WindowFailure | NotImplemented;
		list: () => WindowListResult | WindowFailure | NotImplemented;
		isOpen: (args: WindowLabelArgs) => WindowOpenResult | WindowFailure | NotImplemented;
		/** The window this page is in, from the identity its request carried. */
		label: (args: unknown, ctx: PluginContext) => WindowLabelAnswer;
	} & WindowStateCommands &
		WindowChromeCommands &
		WindowCaptureCommands
> {
	const act = <Result>(
		command: string,
		run: (native: WindowNative, label: string) => Result,
		args: unknown,
	): Result | WindowFailure | NotImplemented => {
		if (!adapter) return missingWindow(command);
		const native = adapter;
		const label = readLabel(args);
		if (label === undefined) return invalidLabel(args);
		const unknown = knownWindow(native, label);
		if (unknown) return unknown;
		try {
			return run(native, label);
		} catch (error) {
			return failure(error, label);
		}
	};

	return definePlugin({
		name: "window",
		commands: {
			create: (args: WindowCreateArgs, ctx?: PluginContext) =>
				createWindowCommand(adapter, args, ctx),
			close: (args: WindowLabelArgs, ctx?: BridgePluginContext) =>
				act(
					"close",
					(native, label) => {
						native.close(label);
						// A closed window's bearer must not outlive it. The bridge owns the ledger;
						// this is the one place that knows a real close happened. A page-initiated
						// controller closing another window revokes that window's tokens, as intended.
						ctx?.revokeDocumentTokens?.(label);
						logEvent(
							windowRecord({
								event: "close",
								label,
								visible: false,
							}),
						);
						return {
							ok: true as const,
							label,
							closed: true as const,
						};
					},
					args,
				),
			focus: (args: WindowLabelArgs) =>
				act(
					"focus",
					(native, label) => {
						native.focus(label);
						logEvent(
							windowRecord({
								event: "focus",
								label,
								visible: true,
							}),
						);
						return {
							ok: true as const,
							label,
							focused: true as const,
						};
					},
					args,
				),
			setTitle: (args: WindowSetTitleArgs) => {
				if (!adapter) return missingWindow("setTitle");
				const native = adapter;
				const label = readLabel(args);
				if (label === undefined) return invalidLabel(args);
				const title = typeof args?.title === "string" ? args.title : undefined;
				if (title === undefined) return invalidTitle(label, args?.title, "setTitle");
				const unknown = knownWindow(native, label);
				if (unknown) return unknown;
				try {
					native.setTitle(label, title);
					return { ok: true as const, label, title };
				} catch (error) {
					return failure(error, label);
				}
			},
			list: () => {
				if (!adapter) return missingWindow("list");
				try {
					return { ok: true as const, labels: [...adapter.list()] };
				} catch (error) {
					return failure(error);
				}
			},
			isOpen: (args: WindowLabelArgs) =>
				act(
					"isOpen",
					(native, label) => ({
						ok: true as const,
						label,
						open: native.isOpen(label),
					}),
					args,
				),
			// Which window this page is in. The request carries the label the page was opened with,
			// so the bridge hands it over; no adapter is asked, because no platform can tell which
			// window a request came from. A request with no label is refused by name.
			label: (_args: unknown, ctx: PluginContext) => labelCommand(ctx.window),
			// Size, position, always-on-top, fullscreen, minimize and maximize live
			// in their own modules; they refuse in the same order `act` does. So do
			// the title bar, the opacity and the pointer.
			...windowStateCommands(adapter),
			...windowChromeCommands(adapter),
			// The page's own render, as a base64 PNG. A platform with no webview
			// snapshot API answers `not-implemented` naming it.
			...windowCaptureCommands(adapter),
		},
	});
}

/** The default registration: honest about the missing platform. */
export const windowPlugin = createWindowPlugin();
