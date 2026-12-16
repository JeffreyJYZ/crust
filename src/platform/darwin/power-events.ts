/**
 * The macOS push half of `crust:power`: the six `NSNotificationCenter` observers and the single
 * `JSCallback` they report through. The C unit (`power_events.c`, joined with the battery unit)
 * builds one runtime `NSObject` subclass whose six selectors call one function pointer carrying a
 * scalar kind, so no object and no block ever crosses `bun:ffi`.
 * One trampoline per process: C holds a single sink pointer, so a second `JSCallback` would never be
 * reached. Every live adapter registers its listeners in one shared registry, and a dispatch sends
 * the kind to each adapter that subscribed to it, so a second adapter cannot silence the first.
 * Re-subscribing a kind on one adapter replaces only that adapter's listener.
 */

import { FFIType, JSCallback } from "bun:ffi";
import { powerUnit, type PowerUnit } from "./power-ffi.ts";

/**
 * The kinds the C unit reports; keep in step with the PW_* defines and the `pw_watches` table in the
 * shim, which is the only place a kind is paired with its notification name.
 */
export const POWER_EVENT_KIND = {
	sleep: 1,
	lock: 2,
	wake: 3,
	screensleep: 4,
	screenwake: 5,
	unlock: 6,
} as const;

export interface DarwinPowerEvents {
	onSleep(listener: () => void): boolean;
	onLock(listener: () => void): boolean;
	onWake(listener: () => void): boolean;
	onScreenSleep(listener: () => void): boolean;
	onScreenWake(listener: () => void): boolean;
	onUnlock(listener: () => void): boolean;
}

type Provider = () => PowerUnit;
type Listener = () => void;

function pointerOf(callback: JSCallback): number {
	const raw: unknown = callback.ptr;
	const value = typeof raw === "number" ? raw : typeof raw === "bigint" ? Number(raw) : 0;
	if (value === 0) throw new Error("crust: JSCallback exposed no usable pointer");
	return value;
}

/** One trampoline for the process, and one listener slot per adapter token. */
let channel: JSCallback | undefined;
const subscribers = new Map<object, Map<number, Listener>>();
const registered = new WeakSet<Provider>();

/** A kind reaches every adapter that subscribed to it; a throw never escapes into AppKit. */
const dispatch = (kind: number): number => {
	const event = Number(kind);
	for (const listeners of subscribers.values()) {
		const listener = listeners.get(event);
		if (listener === undefined) continue;
		try {
			listener();
		} catch {
			// An exception crossing back into AppKit aborts the process.
		}
	}
	return 0;
};

/**
 * Point the one shared callback at a unit's C sink once. A real app passes the same `powerUnit`
 * every time, so the native pointer is written once; a test that supplies its own fake unit gets
 * its own write without disturbing other test files that share this module.
 */
const ensure = (provider: Provider): void => {
	if (channel === undefined) {
		channel = new JSCallback((rawKind: number) => dispatch(Number(rawKind)), {
			args: [FFIType.i32],
			returns: FFIType.i32,
		});
	}
	if (registered.has(provider)) return;
	registered.add(provider);
	provider().symbols.crust_power_set_sink(pointerOf(channel));
};

/**
 * Build an adapter over the shared channel. `unit` is a seam so a test can supply a fake symbol
 * table without compiling C or registering a real notification observer.
 */
export function darwinPowerEvents(
	unit: Provider = powerUnit,
): DarwinPowerEvents & { fire(kind: number): void } {
	const token = {};
	const listeners = new Map<number, Listener>();
	subscribers.set(token, listeners);

	const arm = (kind: number, listener: Listener): boolean => {
		listeners.set(kind, listener);
		ensure(unit);
		return Number(unit().symbols.crust_power_watch(kind) ?? 0) === 1;
	};

	return {
		onSleep: (listener) => arm(POWER_EVENT_KIND.sleep, listener),
		onLock: (listener) => arm(POWER_EVENT_KIND.lock, listener),
		onWake: (listener) => arm(POWER_EVENT_KIND.wake, listener),
		onScreenSleep: (listener) => arm(POWER_EVENT_KIND.screensleep, listener),
		onScreenWake: (listener) => arm(POWER_EVENT_KIND.screenwake, listener),
		onUnlock: (listener) => arm(POWER_EVENT_KIND.unlock, listener),
		/** Test seam: drive the shared dispatch the trampoline uses, without a real notification. */
		fire: (kind) => {
			dispatch(kind);
		},
	};
}
