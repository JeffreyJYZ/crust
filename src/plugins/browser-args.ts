/**
 * Argument reading for `crust:browser`, kept apart so the five command handlers stay short. Every
 * refusal is a `bad-request` that names the argument and what arrived, because the caller can fix
 * all of them without touching the native side.
 */
import type {
	BrowserBounds,
	BrowserFailure,
	BrowserInsets,
	BrowserUpdate,
} from "./browser-types";

/** A required, non-empty string argument. */
export function readText(args: unknown, key: string, command: string): string | BrowserFailure {
	const value =
		typeof args === "object" && args !== null
			? (args as Record<string, unknown>)[key]
			: undefined;
	if (typeof value !== "string" || value.length === 0) {
		return {
			ok: false,
			code: "bad-request",
			message: `browser.${command}: ${key} must be a non-empty string, got ${JSON.stringify(value)}`,
		};
	}
	return value;
}

/** A finite number, with a fallback for an omitted optional coordinate. */
function numberAt(
	box: Record<string, unknown>,
	key: string,
	fallback: number | undefined,
): number | undefined {
	const value = box[key];
	if (value === undefined) return fallback;
	return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

const BOUND_KEYS = ["x", "y", "width", "height"] as const;

/**
 * `{ x, y, width, height }`, either nested under `bounds` or flat on the arguments. `x` and `y`
 * default to 0 so a surface can be placed flush with the window edge; `width` and `height` are
 * required because a zero-sized surface is invisible and reads as a failure.
 */
export function readBounds(args: unknown, command: string): BrowserBounds | BrowserFailure {
	const outer =
		typeof args === "object" && args !== null ? (args as Record<string, unknown>) : undefined;
	const nested = outer?.bounds;
	const box =
		typeof nested === "object" && nested !== null ? (nested as Record<string, unknown>) : outer;
	if (box === undefined) {
		return {
			ok: false,
			code: "bad-request",
			message: `browser.${command}: bounds must be an object with ${BOUND_KEYS.join(", ")}, got ${JSON.stringify(nested)}`,
		};
	}
	const x = numberAt(box, "x", 0);
	const y = numberAt(box, "y", 0);
	const width = numberAt(box, "width", undefined);
	const height = numberAt(box, "height", undefined);
	if (x === undefined || y === undefined || width === undefined || height === undefined) {
		return {
			ok: false,
			code: "bad-request",
			message:
				`browser.${command}: bounds needs finite numbers for ${BOUND_KEYS.join(", ")}; ` +
				`got ${JSON.stringify({ x: box.x, y: box.y, width: box.width, height: box.height })}`,
		};
	}
	if (width <= 0 || height <= 0) {
		return {
			ok: false,
			code: "bad-request",
			message: `browser.${command}: bounds width and height must be greater than 0, got ${width}x${height}`,
		};
	}
	return { x, y, width, height };
}

const INSET_KEYS = ["top", "right", "bottom", "left"] as const;

/**
 * `{ top, right, bottom, left }`, nested under `insets` or flat on the arguments. Every margin is
 * required and non-negative: a negative margin would place the surface outside its host.
 */
export function readInsets(args: unknown, command: string): BrowserInsets | BrowserFailure {
	const outer =
		typeof args === "object" && args !== null ? (args as Record<string, unknown>) : undefined;
	const nested = outer?.insets;
	const box =
		typeof nested === "object" && nested !== null ? (nested as Record<string, unknown>) : outer;
	if (box === undefined) {
		return {
			ok: false,
			code: "bad-request",
			message: `browser.${command}: insets must be an object with ${INSET_KEYS.join(", ")}, got ${JSON.stringify(nested)}`,
		};
	}
	const values = INSET_KEYS.map((key) => numberAt(box, key, undefined));
	if (values.some((value) => value === undefined)) {
		return {
			ok: false,
			code: "bad-request",
			message:
				`browser.${command}: insets needs finite numbers for ${INSET_KEYS.join(", ")}; ` +
				`got ${JSON.stringify({ top: box.top, right: box.right, bottom: box.bottom, left: box.left })}`,
		};
	}
	const [top, right, bottom, left] = values as [number, number, number, number];
	if (top < 0 || right < 0 || bottom < 0 || left < 0) {
		return {
			ok: false,
			code: "bad-request",
			message: `browser.${command}: insets must be 0 or greater, got ${JSON.stringify({ top, right, bottom, left })}`,
		};
	}
	return { top, right, bottom, left };
}

/** The geometry one open carries: exactly one of the two forms, never neither and never both. */
export type Geometry =
	| { bounds: BrowserBounds; insets?: undefined }
	| { insets: BrowserInsets; bounds?: undefined };

/** Read `bounds` or `insets` from an open, refusing an ambiguous or empty pair. */
export function readGeometry(args: unknown, command: string): Geometry | BrowserFailure {
	const outer =
		typeof args === "object" && args !== null ? (args as Record<string, unknown>) : undefined;
	const hasBounds = outer?.bounds !== undefined;
	const hasInsets = outer?.insets !== undefined;
	if (hasBounds && hasInsets) {
		return {
			ok: false,
			code: "bad-request",
			message: `browser.${command}: give exactly one of bounds or insets, not both`,
		};
	}
	if (hasInsets) {
		const insets = readInsets(args, command);
		return "ok" in insets ? insets : { insets };
	}
	if (hasBounds) {
		const bounds = readBounds(args, command);
		return "ok" in bounds ? bounds : { bounds };
	}
	return {
		ok: false,
		code: "bad-request",
		message: `browser.${command}: one of bounds or insets is required`,
	};
}

/** The patch one `browser.update` carries: at least one field, and never both geometry forms. */
export function readUpdate(args: unknown, command: string): { patch: BrowserUpdate } | BrowserFailure {
	const outer =
		typeof args === "object" && args !== null ? (args as Record<string, unknown>) : undefined;
	const hasBounds = outer?.bounds !== undefined;
	const hasInsets = outer?.insets !== undefined;
	const hasVisible = outer?.visible !== undefined;
	if (!hasBounds && !hasInsets && !hasVisible) {
		return {
			ok: false,
			code: "bad-request",
			message: `browser.${command}: one of insets, bounds or visible is required`,
		};
	}
	if (hasBounds && hasInsets) {
		return {
			ok: false,
			code: "bad-request",
			message: `browser.${command}: give exactly one of bounds or insets, not both`,
		};
	}
	const patch: BrowserUpdate = {};
	if (hasInsets) {
		const insets = readInsets(args, command);
		if ("ok" in insets) return insets;
		patch.insets = insets;
	}
	if (hasBounds) {
		const bounds = readBounds(args, command);
		if ("ok" in bounds) return bounds;
		patch.bounds = bounds;
	}
	if (hasVisible) {
		const visible = outer?.visible;
		if (typeof visible !== "boolean") {
			return {
				ok: false,
				code: "bad-request",
				message: `browser.${command}: visible must be a boolean, got ${JSON.stringify(visible)}`,
			};
		}
		patch.visible = visible;
	}
	return { patch };
}
