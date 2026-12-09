/**
 * The pump timer: Cocoa's run loop driven from a self-rearming `setTimeout` chain, plus the one
 * per-tick hook a native surface needs. Its own module because `platform.ts` is at the line cap and
 * this is a separate responsibility, a timer, not AppKit lifecycle.
 */
/** The shim's -1 means no window is painting. Events are still serviced on that tick. */
export const OCCLUDED_PUMP_INTERVAL_MS = 100;

/**
 * Bound on a deferred first tick: a windowless launch still gets its loop serviced this long
 * after `start`. Far past a real launch's first window, so only a windowless one rides it.
 */
export const FIRST_PUMP_TICK_FALLBACK_MS = 100;

/**
 * Boot interval and length, mirroring the shim grace (`SHIM_STARTUP_TICKS` in `shim/app.c`):
 * paint only advances inside `shim_pump`, so the next-tick wait quantizes first paint.
 * 120 ticks at 4 ms covers launch to first frame, then the steady interval takes over.
 */
export const BOOT_PUMP_INTERVAL_MS = 4;
export const BOOT_TICK_COUNT = 120;

/**
 * Progress clock for waits that must survive a starved runner: one interval per tick, never
 * wall time, so a stalled loop pauses deadlines with it instead of firing against it.
 */
let progressMs = 0;
export const pumpProgressMs = (): number => progressMs;

export interface Pump {
	start(intervalMs: number, tick: () => unknown, slowMs?: number): void;
	stop(): void;
	/**
	 * Let a deferred first tick run: schedules it, never runs it inline. No-op once running,
	 * so a later window gets no re-deferral or fresh boot stretch: boot covers launch only.
	 */
	releaseFirstTick(): void;
	readonly pumping: boolean;
	readonly ticks: number;
	readonly bootTicksLeft: number;
	/**
	 * True once the boot budget is exhausted. The pump gets no first-frame report, so the
	 * caller sets exhaustion against its own first-frame mark.
	 */
	readonly bootExpiredBeforePaint: boolean;
}

export interface PumpOptions {
	/**
	 * Runs before every tick: a preview panel closed by its red button never reaches
	 * `Platform.destroy`, so order it out here. Free when no panel was ever shown.
	 */
	beforeTick?: () => void;
	/**
	 * Park the first tick until `releaseFirstTick`, after the first load is issued.
	 * A function form is evaluated once per `start`, so an env getter re-reads at `pump()`.
	 */
	deferFirstTick?: boolean | (() => boolean);
	/**
	 * Fast interval for the first `BOOT_TICK_COUNT` painting ticks; occluded ticks do not
	 * consume the stretch. Unset is steady from the first tick. Function form per `start`.
	 */
	bootIntervalMs?: number | (() => number | undefined);
}

/** Opt-in perf accounting: off by default, so the shipped pump has no clock reads or sample array. */
const STATS = process.env.CRUST_PUMP_STATS === "1";
const SAMPLE_CAP = 4096;
const REPORT_EVERY = 120;

/** Throw naming the interval; a refused start has already stopped the old chain. */
const requirePositiveMs = (name: string, value: number): void => {
	if (!Number.isFinite(value) || value <= 0) {
		throw new Error(`pump: ${name} must be a positive number, got ${value}`);
	}
};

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
	let bootExpiredBeforePaint = false;
	let generation = 0;

	const stop = (): void => {
		generation++; // older chains must not count or re-arm
		running = false;
		pendingStep = undefined;
		bootTicksLeft = 0;
		bootExpiredBeforePaint = false;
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
		// Scheduled, not inline: a sync tick inside window creation would undo the deferral.
		timer = setTimeout(step, 0);
	};

	const start = (
		intervalMs: number,
		tick: () => unknown,
		slowMs: number = OCCLUDED_PUMP_INTERVAL_MS,
	): void => {
		if (running) stop();
		const gen = ++generation;
		const { bootIntervalMs: bootOption, deferFirstTick: deferOption } = options;
		const bootIntervalMs = typeof bootOption === "function" ? bootOption() : bootOption;
		const deferFirstTick =
			typeof deferOption === "function" ? deferOption() : deferOption === true;
		requirePositiveMs("intervalMs", intervalMs);
		requirePositiveMs("slowMs", slowMs);
		if (bootIntervalMs !== undefined) requirePositiveMs("bootIntervalMs", bootIntervalMs);
		running = true;
		bootTicksLeft = bootIntervalMs === undefined ? 0 : BOOT_TICK_COUNT;
		bootExpiredBeforePaint = false;
		if (samples) started = performance.now();
		const step = (): void => {
			if (!running || gen !== generation) return;
			pendingStep = undefined;
			const begin = samples ? performance.now() : 0;
			options.beforeTick?.();
			if (!running || gen !== generation) return;
			// A null from an unbound shim symbol is a normal tick; only -1 means occluded.
			const status = Number(tick() ?? 0);
			if (!running || gen !== generation) return;
			count++;
			const occluded = status === -1;
			const inBoot = bootTicksLeft > 0 && !occluded;
			if (inBoot) {
				bootTicksLeft--;
				if (bootTicksLeft === 0) bootExpiredBeforePaint = true;
			}
			const interval = occluded
				? slowMs
				: inBoot
					? (bootIntervalMs ?? intervalMs)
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
							`max=${sorted[take - 1]?.toFixed(3)} bootExpiredBeforePaint=${bootExpiredBeforePaint ? 1 : 0}`,
					);
				}
			}
			if (!running || gen !== generation) return;
			timer = setTimeout(step, interval);
		};
		if (deferFirstTick) {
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
		get bootTicksLeft() {
			return bootTicksLeft;
		},
		get bootExpiredBeforePaint() {
			return bootExpiredBeforePaint;
		},
	};
}
