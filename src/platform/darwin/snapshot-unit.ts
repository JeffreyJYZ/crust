/**
 * The snapshot C unit: `shim/snapshot.c` plus its reads in `shim/snapshot_read.c` and the
 * flatness measurement in `shim/snapshot_flat.c`, compiled together at first capture by `cc()`
 * — one unit, because the reads live on the statics the completion handler fills. It builds a GLOBAL block for
 * `-[WKWebView takeSnapshotWithConfiguration:completionHandler:]`, which is how a block crosses
 * into WebKit at all, and the picture itself never leaves C: the handler encodes PNG bytes, keeps
 * them, and reports the length so the caller can copy into an exact-size buffer, exactly as the
 * clipboard image unit does.
 * Nothing here reads the display, so no Screen Recording grant is involved.
 */

import { cc, FFIType } from "bun:ffi";
import { createHash } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// A compiled binary has no readable `import.meta.dir`, so the C parts travel inside it as text.
import blockPart from "./shim/snapshot.c" with { type: "text" };
import flatPart from "./shim/snapshot_flat.c" with { type: "text" };
import idPart from "./shim/snapshot_ids.c" with { type: "text" };
import picturesPart from "./shim/snapshot_pictures.c" with { type: "text" };
import primePart from "./shim/snapshot_prime.c" with { type: "text" };
import readPart from "./shim/snapshot_read.c" with { type: "text" };

// `snapshot_pictures.c` sits after `snapshot.c` (whose `shot_encode` it calls) and before
// `snapshot_ids.c` (whose `shot_finish` it defines) and the reads, which name its slots.
export const snapshotSource = `${blockPart}\n${flatPart}\n${picturesPart}\n${idPart}\n${readPart}\n${primePart}`;

const P = FFIType.ptr;
const I32 = FFIType.i32;
const I64 = FFIType.i64;
const F64 = FFIType.f64;
const V = FFIType.void;

/** `crust_shot_take`'s answers; `started` is the only one a caller accepts. */
export const SNAPSHOT_STATUS = {
	started: 0,
	unavailable: 1,
	noConfig: 2,
	noBlock: 3,
	/**
	 * The render was sent but WebKit never called the completion handler. Measured on macOS 27 for
	 * a window ordered front at -4000,-4000 that had never been composited: the page keeps running,
	 * `takeSnapshot` starts, and no answer ever arrives. `createPDFWithConfiguration:` stalls in the
	 * same state, so there is no picture to fall back to — the caller needs this name, not a wait.
	 */
	noCompletion: 4,
	/** WebKit called back with no image: the view rendered nothing. */
	noPicture: 5,
} as const;

const REASONS: Record<number, string> = {
	[SNAPSHOT_STATUS.unavailable]:
		"the webview is missing, or has no takeSnapshotWithConfiguration:completionHandler:",
	[SNAPSHOT_STATUS.noConfig]: "WKSnapshotConfiguration did not build",
	[SNAPSHOT_STATUS.noBlock]: "the completion block could not be built",
	[SNAPSHOT_STATUS.noCompletion]:
		"WebKit never called the snapshot completion handler: this view has no composited picture (an offscreen window that has never been shown), so window.capture cannot produce a PNG; show the window so WebKit composites it, then retry",
	[SNAPSHOT_STATUS.noPicture]:
		"WebKit answered the snapshot with no image: the view rendered nothing",
};

/** Why a capture answered what it did, including a status this build does not know. */
export function snapshotStartReason(status: number): string {
	return REASONS[status] ?? `unknown status ${status} while starting a snapshot`;
}

/** The exports, as `bun:ffi` hands them back; `SnapshotNative` is the seam a fake replaces. */
export interface SnapshotUnit {
	symbols: {
		crust_shot_set_sink: (sink: number) => void;
		crust_shot_available: (web: number) => number;
		crust_shot_take: (web: number, id: number) => number;
		/** Unsupported WebKit SPI: 1 when the occlusion-toggle selector existed, else 0. */
		crust_shot_occlusion: (web: number, enabled: number) => number;
		/** Private, harness-only NSWindow SPI: 1 when `_setOcclusionStateIsVisible:` exists. */
		crust_shot_prime_available: (web: number) => number;
		/** Set or clear the composited bit; 1 only when the private selector existed. */
		crust_shot_prime: (web: number, enabled: number) => number;
		/** Public `occlusionState` bit 2, so a test can prove the bit was restored. */
		crust_shot_composited: (web: number) => number;
		crust_shot_width: (id: number) => number;
		crust_shot_height: (id: number) => number;
		crust_shot_scale: (id: number) => number;
		/** 1 when the finished bitmap is one flat colour, measured from the bitmap rep. */
		crust_shot_flat: (id: number) => number;
		crust_shot_length: (id: number) => number;
		crust_shot_read: (id: number, dst: number, cap: number) => number;
		/** Releases one generation's picture once read. */
		crust_shot_forget: (id: number) => void;
		crust_shot_block_ready: () => number;
		/** Free every block whose completion can no longer arrive; 1 when the table emptied. */
		crust_shot_blocks_drain: () => number;
		/** How many blocks still wait for a completion. */
		crust_shot_blocks_pending: () => number;
	};
}

export type SnapshotNative = SnapshotUnit["symbols"];

function compile(): SnapshotUnit {
	/** Content-hashed, so a second launch reuses the file and TinyCC's cache. */
	const hash = createHash("sha256").update(snapshotSource).digest("hex").slice(0, 16);
	const file = join(tmpdir(), `crust-snapshot-${hash}.c`);
	if (!existsSync(file)) writeFileSync(file, snapshotSource);
	return cc({
		source: file,
		flags: ["-framework", "AppKit", "-framework", "Foundation", "-framework", "WebKit"],
		symbols: {
			crust_shot_set_sink: { args: [P], returns: V },
			crust_shot_available: { args: [P], returns: I32 },
			crust_shot_take: { args: [P, I32], returns: I32 },
			crust_shot_occlusion: { args: [P, I32], returns: I32 },
			crust_shot_prime_available: { args: [P], returns: I32 },
			crust_shot_prime: { args: [P, I32], returns: I32 },
			crust_shot_composited: { args: [P], returns: I32 },
			crust_shot_width: { args: [I32], returns: I64 },
			crust_shot_height: { args: [I32], returns: I64 },
			crust_shot_scale: { args: [I32], returns: F64 },
			crust_shot_flat: { args: [I32], returns: I32 },
			crust_shot_length: { args: [I32], returns: I64 },
			crust_shot_read: { args: [I32, P, I64], returns: I64 },
			crust_shot_forget: { args: [I32], returns: V },
			crust_shot_block_ready: { args: [], returns: I32 },
			crust_shot_blocks_drain: { args: [], returns: I32 },
			crust_shot_blocks_pending: { args: [], returns: I32 },
		},
	}) as unknown as SnapshotUnit;
}

let unitOnce: SnapshotUnit | undefined;

/** Compile at most once per process; `cc()` costs 3–30 ms and runs on the first capture. */
export function snapshotUnit(): SnapshotUnit {
	if (process.platform !== "darwin") {
		throw new Error(`crust: window.capture needs WebKit, and this is ${process.platform}`);
	}
	return (unitOnce ??= compile());
}

/**
 * Free every completion block whose callback can no longer arrive, for a quit that stopped the pump.
 * 1 when the table emptied; 0 when the unit is not loaded, which is also "nothing outstanding".
 */
export function drainSnapshotBlocks(): boolean {
	if (unitOnce === undefined) return true;
	return Number(unitOnce.symbols.crust_shot_blocks_drain() ?? 1) === 1;
}

/** Whether the unit compiles and the completion block builds, proved with no window. */
export function snapshotUnitStatus(): { available: boolean; reason: string } {
	try {
		const { symbols } = snapshotUnit();
		const ready = Number(symbols.crust_shot_block_ready() ?? 0) === 1;
		return ready
			? { available: true, reason: "compiled" }
			: {
					available: false,
					reason: "the global completion block did not build",
				};
	} catch (error) {
		return {
			available: false,
			reason: error instanceof Error ? error.message : String(error),
		};
	}
}
