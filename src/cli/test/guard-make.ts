import {
	COMMAND_TIMEOUT_MS,
	type CapturedFocus,
	bunSyncRunner,
	captureTarget,
	type GuardHooks,
	type GuardOptions,
	GUARD_SIGNALS,
	OWN_NAME,
	OWN_PATH,
	parseFullscreen,
	processHooks,
	processPath,
	quote,
	refusal,
	windowCount,
} from "./guard-core.ts";

export function makeGuard(options: GuardOptions) {
	const fallback = options.fallback;
	const write = options.write ?? ((line: string) => void process.stderr.write(line));
	const hooks = options.hooks ?? processHooks;
	const ignore = options.ignore ?? [];

	let target: CapturedFocus | undefined;
	let armed = false;
	let restored = false;
	let noted = false;
	let disarm = (): void => {};

	const note = (reason: string): void => {
		if (noted) return;
		noted = true;
		if (fallback !== undefined) write(`focus: ${reason}; restoring ${fallback} instead\n`);
		else write(`focus: ${reason}; no fallback configured, leaving focus alone\n`);
	};

	const restoreSync = (): void => {
		if (options.platform !== "darwin" || restored) return;
		restored = true;
		if (target?.fullscreen === true) return;
		const name = target?.name ?? fallback;
		if (name === undefined) return;
		options.run(["open", "-a", name], COMMAND_TIMEOUT_MS);
	};

	const decide = (): CapturedFocus | undefined => {
		if (options.platform !== "darwin") return undefined;
		const captured = captureTarget(options.run);
		if (captured === undefined) {
			// Could not capture a name: no restore unless a fallback was configured.
			if (fallback === undefined) return undefined;
			return { name: fallback, fullscreen: false };
		}
		const reason = refusal(captured.name, options.run, ignore);
		if (reason === undefined) return captured;
		note(reason);
		if (fallback === undefined) return undefined;
		return { name: fallback, fullscreen: false };
	};

	const guardFocus = (): CapturedFocus | undefined => {
		if (armed) return target;
		armed = true;
		const offs = GUARD_SIGNALS.map((signal) =>
			hooks.on(signal, () => {
				restoreSync();
				disarm();
				hooks.die(signal);
			}),
		);
		offs.push(hooks.on("exit", restoreSync));
		disarm = () => {
			for (const off of offs) off();
			offs.length = 0;
		};
		target = decide();
		return target;
	};

	return { guardFocus };
}

export const guardFocus = makeGuard({
	run: bunSyncRunner,
	platform: process.platform,
	fallback: process.env.CRUST_FOCUS_FALLBACK,
	ignore: (process.env.CRUST_FOCUS_IGNORE ?? "")
		.split(",")
		.map((name) => name.trim())
		.filter((name) => name.length > 0),
}).guardFocus;
