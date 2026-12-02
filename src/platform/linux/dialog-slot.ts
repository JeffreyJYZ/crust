/**
 * The one native dialog slot, serialised on the JavaScript side. Linux has a single global dialog in
 * the C shim: a second `shim_dialog_open` destroys the first and replaces its state. A page can issue
 * two picks in one turn (the bridge admits 32 invokes per token), so the adapter must not start one
 * while another is up.
 *
 * A second pick waits for the first to release rather than stealing its panel. The wait is bounded:
 * a panel nobody answers cannot hold a queued pick forever, so the queued pick refuses by name.
 */

/** How long a queued pick waits for the panel ahead of it before refusing. */
export const DIALOG_QUEUE_TIMEOUT_MS = 120_000;

export interface DialogTurn {
	/** True when the native slot was free; a queued turn must await `wait` before starting. */
	immediate: boolean;
	wait?: Promise<void>;
	release(): void;
}

interface Waiter {
	grant(): void;
	fail(error: Error): void;
	timer: ReturnType<typeof setTimeout>;
}

/**
 * Create one slot. `claim()` is synchronous so the first pick reaches the native start in the same
 * turn; only a queued pick yields. `release()` is idempotent and advances the queue by one.
 */
export function createDialogSlot(timeoutMs: number = DIALOG_QUEUE_TIMEOUT_MS) {
	let held = false;
	const queue: Waiter[] = [];

	const advance = (): void => {
		const next = queue.shift();
		if (!next) {
			held = false;
			return;
		}
		clearTimeout(next.timer);
		next.grant();
	};

	const claim = (command: string): DialogTurn => {
		if (!held) {
			held = true;
			return { immediate: true, release: () => advance() };
		}
		let active = false;
		let grant!: () => void;
		let fail!: (error: Error) => void;
		const wait = new Promise<void>((resolve, reject) => {
			grant = () => {
				active = true;
				resolve();
			};
			fail = reject;
		});
		const waiter: Waiter = {
			grant,
			fail,
			timer: setTimeout(() => {
				const at = queue.indexOf(waiter);
				if (at >= 0) queue.splice(at, 1);
				fail(
					new Error(
						`crust: ${command} timed out waiting for the open panel; cancel it first`,
					),
				);
			}, timeoutMs),
		};
		queue.push(waiter);
		return {
			immediate: false,
			wait,
			release: () => {
				if (active) advance();
			},
		};
	};

	return { claim };
}
