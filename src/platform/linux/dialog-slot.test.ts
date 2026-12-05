/**
 * The concurrent-dialog fix, proved without GTK. The fake models the shim's one global status and
 * one global path pair, so a second start that replaces the slot is visible here.
 */
import { describe, expect, test } from "bun:test";
import type { LinuxShim } from "./shim-ffi.ts";
import { createDialogSlot, DIALOG_QUEUE_TIMEOUT_MS } from "./dialog-slot.ts";
import { fakeDialogShim } from "./dialog-fake.ts";
import { LINUX_DIALOG_START, LINUX_DIALOG_STATUS, linuxDialogAdapter } from "./dialog.ts";

/** Two starts from one adapter, each with its own answer, over a single native status/paths pair. */
function twoPanelShim() {
	const fake = fakeDialogShim({ paths: ["/first"] });
	let starts = 0;
	let current = ["/first"];
	const symbols: LinuxShim = {
		...fake.symbols,
		shim_dialog_open: (title, filters, multiple, directory, parent) => {
			starts++;
			current = starts === 1 ? ["/first"] : ["/second"];
			return Number(
				fake.symbols.shim_dialog_open?.(title, filters, multiple, directory, parent) ?? 1,
			);
		},
		shim_dialog_count: () => current.length,
		shim_dialog_path: (index) => current[index] ?? "",
	};
	return { fake, symbols, starts: () => starts };
}

describe("overlapping picks on Linux", () => {
	test("the second waits its turn instead of replacing the first panel", async () => {
		const { fake, symbols, starts } = twoPanelShim();
		const native = linuxDialogAdapter(undefined, symbols);

		const first = native.pickOpen({});
		const second = native.pickOpen({});
		// Synchronous check: a queued start must not have reached the native slot yet.
		expect(starts()).toBe(1);

		fake.status = LINUX_DIALOG_STATUS.accepted;
		expect(await first).toEqual({ paths: ["/first"] });
		await Bun.sleep(0); // let the queued pick take its turn
		expect(starts()).toBe(2);
		expect(fake.status).toBe(LINUX_DIALOG_STATUS.pending);

		fake.status = LINUX_DIALOG_STATUS.accepted;
		expect(await second).toEqual({ paths: ["/second"] });
		expect(starts()).toBe(2);
	});

	test("cancel releases the slot so the queued pick can start", async () => {
		const { fake, symbols, starts } = twoPanelShim();
		const native = linuxDialogAdapter(undefined, symbols);
		const first = native.pickOpen({});
		const second = native.pickOpen({});

		expect(await native.cancel()).toEqual({ cancelled: true, paths: [] });
		expect(await first).toEqual({ paths: [] });
		await Bun.sleep(0);
		expect(starts()).toBe(2);
		fake.status = LINUX_DIALOG_STATUS.accepted;
		expect(await second).toEqual({ paths: ["/second"] });
	});
});

describe("native refusals on Linux", () => {
	test("a native busy start is a named error, never a replacement pick", async () => {
		const fake = fakeDialogShim({ start: LINUX_DIALOG_START.busy });
		const native = linuxDialogAdapter(undefined, fake.symbols);
		await expect(native.pickOpen({})).rejects.toThrow("already pending; cancel it first");
	});

	test("a truncated answer refuses the whole pick and still releases the panel", async () => {
		const fake = fakeDialogShim({ paths: ["/a"] });
		const symbols: LinuxShim = { ...fake.symbols, shim_dialog_count: () => -1 };
		const native = linuxDialogAdapter(undefined, symbols);
		const pick = native.pickOpen({});
		fake.status = LINUX_DIALOG_STATUS.accepted;
		await expect(pick).rejects.toThrow(/1023-byte shim buffer/);
		expect(fake.calls).toContain("release");
	});

	test("C14: a panel that never answers is released and named, not hung on", async () => {
		const fake = fakeDialogShim();
		const native = linuxDialogAdapter(undefined, fake.symbols, 20);
		const pick = native.pickOpen({});
		// The status stays pending: exactly the state a stopped pump leaves behind.
		await expect(pick).rejects.toThrow(/openPanel did not answer within 20 ms/);
		expect(fake.calls).toContain("release");
	});
});

describe("the bound on the wait", () => {
	test("a queued turn refuses by name and does not wedge the slot", async () => {
		const slot = createDialogSlot(5);
		const first = slot.claim("openPanel");
		const queued = slot.claim("savePanel");
		expect(first.immediate).toBe(true);
		expect(queued.immediate).toBe(false);
		await expect(queued.wait).rejects.toThrow(
			"crust: savePanel timed out waiting for the open panel; cancel it first",
		);
		queued.release(); // never held the slot: a no-op
		first.release();
		expect(slot.claim("openPanel").immediate).toBe(true);
		expect(DIALOG_QUEUE_TIMEOUT_MS).toBeGreaterThan(0);
	});
});
