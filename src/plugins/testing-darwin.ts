/**
 * The macOS half of `crust:testing`: one promise per evaluation, settled by WebKit's block.
 *
 * `-evaluateJavaScript:completionHandler:` takes a block, which may not cross `bun:ffi`, so
 * `testing-eval.c` builds one block per call and reports its answer through a `JSCallback`. The
 * answer arrives on the main run loop — the one crust's pump drives — and carries the request id,
 * so a completion that arrives after its own command timed out is dropped instead of settling the
 * next command. Commands are chained per window, so a hung evaluation on A cannot hold up B.
 *
 * Nothing here activates an app, moves a window or sends an event: the whole surface is a script in
 * a page the app already owns.
 */

import { cc, FFIType, JSCallback, ptr, toArrayBuffer } from "bun:ffi";
import { materialiseNativeSource } from "@/native-source.ts";

import { pumpProgressMs } from "@/platform/darwin/pump.ts";
import type { WebviewFor } from "@/platform/darwin/webview-target";
import { CrustError } from "../bridge/errors";
import { createHoldMethods, defaultHoldSupport } from "./testing.ts";
import { clickMethods } from "./testing-click-darwin";
import source from "./testing-eval.c" with { type: "text" };
import {
	createEvalQueue,
	createLabeledQueue,
	EVAL_TIMEOUT_MS,
	type EvalQueue,
} from "./testing-eval-queue.ts";
import type { TestingAdapter } from "./testing-types";

const P = FFIType.ptr;
const I32 = FFIType.i32;
const I64 = FFIType.i64;

/**
 * How long one evaluation may stay unanswered before it is reported rather than left hanging.
 * A liveness budget, not a correctness bound: a hidden page at low QoS answers in tens of seconds.
 */
export { EVAL_TIMEOUT_MS };

/** The exported table, typed by hand: `cc()` hands back loose symbols. */
interface TestingNative {
	crust_testing_available: (web: number) => number;
	crust_testing_off_main: () => number;
	crust_testing_set_sink: (sink: number) => void;
	crust_testing_eval: (
		web: number,
		bytes: number,
		length: number | bigint,
		id: number | bigint,
	) => number;
}

let library: TestingNative | undefined;

/** Compile once per process from a private per-user cache, never a planted /tmp path. */
function native(): TestingNative {
	if (library) return library;
	const path = materialiseNativeSource("crust-testing", source);
	library = cc({
		source: path,
		flags: ["-framework", "AppKit", "-framework", "Foundation", "-framework", "WebKit"],
		symbols: {
			crust_testing_available: { args: [P], returns: I32 },
			crust_testing_off_main: { args: [], returns: I32 },
			crust_testing_set_sink: { args: [P], returns: FFIType.void },
			crust_testing_eval: { args: [P, P, I64, I64], returns: I32 },
		},
	}).symbols as unknown as TestingNative;
	return library;
}

let sink: JSCallback | undefined;
let evaluations: EvalQueue | undefined;
const labeled = createLabeledQueue();
let timeoutFrames: (() => number) | undefined;
let timeoutVisibility: (() => string) | undefined;
let timeoutHeartbeat: (() => number) | undefined;
/** Test scaffolding: page frame count for the unconditional timeout diagnostic. */
export function setTestingTimeoutFrames(frames: () => number): void {
	timeoutFrames = frames;
}

/**
 * Page-world signals for the timeout diagnostic. rAF frames stop when WebKit considers the page
 * hidden, so a frame count alone cannot tell a throttled page from a dead one; a `setInterval`
 * heartbeat and `document.visibilityState` can.
 */
export function setTestingTimeoutSignals(signals: {
	visibility?: () => string;
	heartbeat?: () => number;
}): void {
	timeoutVisibility = signals.visibility;
	timeoutHeartbeat = signals.heartbeat;
}

function callbackPointer(callback: JSCallback): number {
	const raw: unknown = callback.ptr;
	const value = typeof raw === "number" ? raw : typeof raw === "bigint" ? Number(raw) : 0;
	if (value === 0) throw new Error("crust: JSCallback exposed no usable pointer");
	return value;
}

/** Record the one sink, on the first evaluation. C keeps a single function pointer. */
function channel(table: TestingNative, queue: EvalQueue): void {
	if (sink !== undefined) return;
	sink = new JSCallback(
		(kind: number, bytes: number, length: number | bigint, id: number | bigint) => {
			const size = Number(length);
			const text =
				size > 0
					? new TextDecoder().decode(new Uint8Array(toArrayBuffer(bytes, 0, size)))
					: "";
			queue.deliver(Number(id), Number(kind), text);
			return 0;
		},
		{ args: [I32, P, I64, I64], returns: I32 },
	);
	table.crust_testing_set_sink(callbackPointer(sink));
}

/** The correlator is per process, because the native sink is; the table is the compiled unit. */
function queueFor(table: TestingNative): EvalQueue {
	if (evaluations === undefined) {
		evaluations = createEvalQueue({
			send: (id, target, bytes) =>
				table.crust_testing_eval(target, ptr(bytes), BigInt(bytes.length), BigInt(id)),
			timeoutMs: EVAL_TIMEOUT_MS,
			// Wall time is the budget: a hidden WebContent process answers in tens of seconds while
			// the runner's pump keeps ticking. Pump progress only gates a *starved runner*, which
			// has had no chance to deliver the completion yet.
			progress: pumpProgressMs,
			frames: () => timeoutFrames?.() ?? -1,
			visibility: () => timeoutVisibility?.() ?? "n/a",
			heartbeat: () => timeoutHeartbeat?.() ?? -1,
			offMain: () => table.crust_testing_off_main(),
			// A stale or mismatched id used to vanish silently, leaving a timeout with no evidence.
			onDrop: ({ id, kind, text, waitedIds, elapsedMs }) =>
				console.warn(
					`crust: dropped completion id=${id} kind=${kind} elapsed=${elapsedMs}ms ` +
						`waited=[${waitedIds.join(",")}] text=${text.slice(0, 80)}`,
				),
			// A timeout is the one moment evidence must not sit behind CRUST_TEST.
			onTimeout: (d) =>
				console.log(
					`crust: eval timeout id=${d.id} waited=[${d.waitedIds.join(",")}] ` +
						`wall=${d.elapsedMs}ms progress=${d.progressStart}->${d.progressNow} ` +
						`frames=${d.framesStart}->${d.framesNow} ` +
						`visibility=${d.visibilityStart}->${d.visibilityNow} ` +
						`heartbeat=${d.heartbeatStart}->${d.heartbeatNow} offMain=${d.offMain}`,
				),
		});
	}
	return evaluations;
}

/**
 * Build the adapter over a window resolver. `web` is the same `WebviewFor` navigation and find use,
 * so a label that names no open window is refused by that resolver, raised here as
 * `unknown-window` — the code every command speaks.
 */
export function darwinTestingAdapter(
	web: WebviewFor,
	table: TestingNative = native(),
	surfaces?: (label: string) => number | undefined,
): TestingAdapter {
	const queue = queueFor(table);
	channel(table, queue);
	const holds = (): Promise<ReturnType<typeof createHoldMethods>> =>
		defaultHoldSupport().then((support) => createHoldMethods(web, support));
	const evaluate = async (label: string | undefined, script: string): Promise<unknown> => {
		let view: number | null;
		try {
			view = web(label);
		} catch (error) {
			if (error instanceof CrustError && error.code === "bad-request") {
				throw Object.assign(new Error(error.message), {
					code: "unknown-window",
				});
			}
			throw error;
		}
		if (view === null || view === 0) {
			throw Object.assign(
				new Error("crust: testing needs a WKWebView and this window has none"),
				{ code: "unknown-window" },
			);
		}
		return labeled.run(label, () => queue.run(view as number, script));
	};
	return {
		evaluate,
		...clickMethods(web, evaluate, surfaces),
		// Harness only: the production guard runs before any private send, and lane A's registry
		// owns the holders, their rollback and the TTL.
		hold: async (label, ttlMs) => (await holds()).hold(label, ttlMs),
		release: async (label) => (await holds()).release(label),
	};
}
