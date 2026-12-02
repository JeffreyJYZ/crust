/**
 * The frame seam `crust:window-state` reads and applies through, split from the command surface for
 * the line cap. The platform's frame members are optional, so a partial adapter is refused by name
 * instead of dying as a TypeError; `.call` keeps `this` on a class-based adapter.
 */

import { readFrame, type WindowFrame } from "./window-persist-store.ts";
import type { WindowFrameNative } from "./window-persist-options.ts";
import { WindowAdapterError } from "./window-types.ts";

export interface FrameCalls {
	read(label: string): WindowFrame;
	apply(label: string, frame: WindowFrame): void;
}

/**
 * Build the read/apply pair, or throw `unknown-adapter` naming the four calls a frame needs. A getter
 * that answered something other than four numbers is a handler error, never a frame of zeros.
 */
export function framesOf(native: WindowFrameNative): FrameCalls {
	const { getSize, getPosition, setSize, setPosition } = native;
	if (!getSize || !getPosition || !setSize || !setPosition) {
		throw new WindowAdapterError(
			"unknown-adapter",
			"crust: window-state needs getSize, getPosition, setSize and setPosition",
		);
	}
	return {
		read: (label: string): WindowFrame => {
			const point = getPosition.call(native, label);
			const size = getSize.call(native, label);
			const frame = readFrame({ ...point, ...size });
			if (frame === undefined) {
				throw new WindowAdapterError(
					"handler-error",
					`crust: window ${JSON.stringify(label)} answered a frame that is not four numbers`,
				);
			}
			return frame;
		},
		apply: (label: string, frame: WindowFrame): void => {
			setSize.call(native, label, {
				width: frame.width,
				height: frame.height,
			});
			setPosition.call(native, label, { x: frame.x, y: frame.y });
		},
	};
}
