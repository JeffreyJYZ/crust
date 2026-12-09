/**
 * The pump timer: Cocoa's run loop driven from a self-rearming `setTimeout` chain, plus the one
 * per-tick hook a native surface needs. Its own module because `platform.ts` is at the line cap and
 * this is a separate responsibility, a timer, not AppKit lifecycle.
 * A repeating interval would coalesce under power saving, so each tick re-arms itself.
 */
/** The shim's -1 means no window is painting. Events are still serviced on that tick. */
export const OCCLUDED_PUMP_INTERVAL_MS = 100;

/**
 * The bound on a deferred first tick: a launch that never creates a window still gets its run
 * loop serviced this long after `start`, instead of never. It sits far past a launching app's
 * first window (tens of ms from pump start to load issue), so a real launch always releases on
 * its load and only a windowless one rides the fallback.
 */
export const FIRST_PUMP_TICK_FALLBACK_MS = 100;

/**
 * The boot-phase pump interval and its length in ticks, mirroring the shim's startup grace
 * (`SHIM_STARTUP_TICKS` in `shim/app.c`, which fails occlusion open for the same first ticks):
 * paint work (`updateWindows`, layer commits) only happens inside `shim_pump`, so the wait for
 * the next tick quantizes first paint. 120 ticks at 4 ms covers the launch to first frame,
 * then the steady interval takes over unchanged.
 */
export const BOOT_PUMP_INTERVAL_MS = 4;
export const BOOT_TICK_COUNT = 120;

/**
 * Progress clock for waits that must survive a starved runner. It advances by one scheduling
 * interval per native tick, never by wall time: a stalled loop delivers neither the answer nor
 * progress, so a deadline measured here pauses with the loop instead of firing against it.
 */
let progressMs = 0;
export const pumpProgressMs = (): number => progressMs;

export interface Pump {
	start(intervalMs: number, tick: () => unknown, slowMs?: number): void;
	stop(): void;
	/** Let a deferred first tick run: schedules it, never runs it inline. No-op once running. */
	releaseFirstTick(): void;
	readonly pumping: boolean;
	readonly ticks: number;
}

export interface PumpOptions {
	/**
	 * Runs before every Cocoa tick. The preview panel is a window of its own, and a window closed with
	 * its red button never reaches `Platform.destroy`, so this is where that panel is ordered out with
	 * it. Free when no panel was ever shown.
	 */
	beforeTick?: () => void;
	/**
	 * Park the first tick until `releaseFirstTick` instead of running it synchronously inside
	 * `start`. The release point is the platform's, after the first window's load is issued, so
	 * the first drain's AppKit lazy loading overlaps the web process starting instead of
	 * preceding the window. The normal cadence chain takes over from the first tick on.
	 */
	deferFirstTick?: boolean;
	/**
	 * Tick at this interval for the first `BOOT_TICK_COUNT` ticks, then the steady `start`
	 * interval. Unset runs the steady interval from the first tick, as before. Paint only
	 * advances inside a tick, so a 16 ms cadence quantizes first paint by up to one interval;
	 * the boot stretch is where that wait sits on the critical path.
	 */
	bootIntervalMs?: number;
}

/** Opt-in perf accounting: off by default, so the shipped pump has no clock reads or sample array. */
const STATS = process.env.CRUST_PUMP_STATS === "1";
const SAMPLE_CAP = 4096;
const REPORT_EVERY = 120;

export function createPump(options: PumpOptions = {}): Pump {
	let running = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let count = 0;
	const samples = STATS ? new Float64Array(SAMPLE_CAP) : undefined;
	let filled = 0;
	let total = 0;
	let started = 0;
	let reported = 0;

	let fallbackTimer: ReturnType<typeof setTimeout> | undefined;
	let pendingStep: (() => void) | undefined;
	let bootTicksLeft = 0;

	const stop = (): void => {
		running = false;
		pendingStep = undefined;
		bootTicksLeft = 0;
		if (timer !== undefined) clearTimeout(timer);
		timer = undefined;
		if (fallbackTimer !== undefined) clearTimeout(fallbackTimer);
		fallbackTimer = undefined;
	};

	const releaseFirstTick = (): void => {
		if (!running || pendingStep === undefined) return;
		const step = pendingStep;
		pendingStep = undefined;
		if (fallbackTimer !== undefined) clearTimeout(fallbackTimer);
		fallbackTimer = undefined;
		// Scheduled, not inline: the caller is still inside window creation, so a synchronous
		// tick would put the drain straight back on the path the deferral exists to leave.
		timer = setTimeout(step, 0);
	};

	const start = (
		intervalMs: number,
		tick: () => unknown,
		slowMs: number = OCCLUDED_PUMP_INTERVAL_MS,
	): void => {
		if (!Number.isFinite(intervalMs) || intervalMs <= 0) {
			throw new Error(`pump: intervalMs must be a positive number, got ${intervalMs}`);
		}
		if (!Number.isFinite(slowMs) || slowMs <= 0) {
			throw new Error(`pump: slowMs must be a positive number, got ${slowMs}`);
		}
		if (
			options.bootIntervalMs !== undefined &&
			(!Number.isFinite(options.bootIntervalMs) || options.bootIntervalMs <= 0)
		) {
			throw new Error(
				`pump: bootIntervalMs must be a positive number, got ${options.bootIntervalMs}`,
			);
		}
		if (running) stop();
		running = true;
		bootTicksLeft = options.bootIntervalMs === undefined ? 0 : BOOT_TICK_COUNT;
		if (samples) started = performance.now();
		const step = (): void => {
			if (!running) return;
			pendingStep = undefined;
			const begin = samples ? performance.now() : 0;
			options.beforeTick?.();
			// A null from an unbound shim symbol is a normal tick; only -1 means occluded.
			const status = Number(tick() ?? 0);
			count++;
			const inBoot = bootTicksLeft > 0;
			if (inBoot) bootTicksLeft--;
			const interval =
				status === -1
					? slowMs
					: inBoot
						? (options.bootIntervalMs ?? intervalMs)
						: intervalMs;
			progressMs += interval;
			if (samples) {
				const elapsed = performance.now() - begin;
				total += elapsed;
				samples[filled++ % SAMPLE_CAP] = elapsed;
				if (filled - reported >= REPORT_EVERY) {
					reported = filled;
					const take = Math.min(filled, SAMPLE_CAP);
					const sorted = Array.from(samples.subarray(0, take)).sort((a, b) => a - b);
					const seconds = (performance.now() - started) / 1000;
					console.log(
						`PUMPSTATS count=${count} tps=${(count / seconds).toFixed(1)} ` +
							`mean=${(total / filled).toFixed(3)} p95=${sorted[Math.floor(take * 0.95)]?.toFixed(3)} ` +
							`max=${sorted[take - 1]?.toFixed(3)}`,
					);
				}
			}
			timer = setTimeout(step, interval);
		};
		if (options.deferFirstTick) {
			pendingStep = step;
			fallbackTimer = setTimeout(releaseFirstTick, FIRST_PUMP_TICK_FALLBACK_MS);
		} else {
			step();
		}
	};

	return {
		start,
		stop,
		releaseFirstTick,
		get pumping() {
			return running;
		},
		get ticks() {
			return count;
		},
	};
}
