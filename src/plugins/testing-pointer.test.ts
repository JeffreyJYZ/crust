/**
 * `pointerDown`, `pointerMove`, `pointerUp` and `drag` against the fake page: the modifier
 * each verb carries, the aliases, the unknown-name refusal, and the no-modifiers default.
 */

import { describe, expect, test } from "bun:test";

import { createTestingPlugin } from "./testing";
import type { FakeEvent } from "./testing-fake";
import { testPage } from "./testing-fixture";
import type { TestingModifierName } from "./testing-pointer-types";

interface Seen {
	type: string;
	shiftKey: boolean;
	metaKey: boolean;
	ctrlKey: boolean;
	altKey: boolean;
}

const POINTER_TYPES = [
	"pointerdown",
	"mousedown",
	"pointermove",
	"mousemove",
	"pointerup",
	"mouseup",
] as const;

function recordPointerEvents(fake: ReturnType<typeof testPage>): Seen[] {
	const seen: Seen[] = [];
	for (const type of POINTER_TYPES) {
		fake.box.addEventListener(type, (event: FakeEvent) => {
			seen.push({
				type,
				shiftKey: event.shiftKey,
				metaKey: event.metaKey,
				ctrlKey: event.ctrlKey,
				altKey: event.altKey,
			});
		});
	}
	return seen;
}

const commandsOf = (fake: ReturnType<typeof testPage>) =>
	createTestingPlugin(fake.adapter).commands;

const BOX = { x: 20, y: 120 };

describe("pointer modifiers", () => {
	test("each of the four names sets its own flag on down, move and up", async () => {
		const cases: [TestingModifierName, keyof Omit<Seen, "type">][] = [
			["shift", "shiftKey"],
			["meta", "metaKey"],
			["ctrl", "ctrlKey"],
			["alt", "altKey"],
		];
		for (const [name, flag] of cases) {
			const fake = testPage();
			const seen = recordPointerEvents(fake);
			const commands = commandsOf(fake);
			await commands.pointerDown({ ...BOX, modifiers: [name] });
			await commands.pointerMove({ ...BOX, modifiers: [name] });
			await commands.pointerUp({ ...BOX, modifiers: [name] });
			expect(seen.map((entry) => entry.type)).toEqual([
				"pointerdown",
				"mousedown",
				"pointermove",
				"mousemove",
				"pointerup",
				"mouseup",
			]);
			for (const entry of seen) {
				expect(entry[flag]).toBe(true);
				for (const other of ["shiftKey", "metaKey", "ctrlKey", "altKey"] as const) {
					if (other !== flag) expect(entry[other]).toBe(false);
				}
			}
		}
	});

	test('"control" and "option" resolve to ctrl and alt', async () => {
		const fake = testPage();
		const seen = recordPointerEvents(fake);
		const commands = commandsOf(fake);
		await commands.pointerDown({ ...BOX, modifiers: ["control", "option"] });
		expect(seen).toEqual([
			{ type: "pointerdown", shiftKey: false, metaKey: false, ctrlKey: true, altKey: true },
			{ type: "mousedown", shiftKey: false, metaKey: false, ctrlKey: true, altKey: true },
		]);
	});

	test('drag with modifiers: ["shift"] carries shiftKey on every move, not only on down', async () => {
		const fake = testPage();
		const seen = recordPointerEvents(fake);
		const answer = await commandsOf(fake).drag({
			from: BOX,
			to: { x: 40, y: 120 },
			steps: 3,
			modifiers: ["shift"],
		});
		expect(answer).toEqual({ ok: true, dragged: true, fake: true });
		const moves = seen.filter(
			(entry) => entry.type === "pointermove" || entry.type === "mousemove",
		);
		expect(moves).toHaveLength(6);
		for (const entry of seen) {
			expect(entry.shiftKey).toBe(true);
			expect(entry.metaKey).toBe(false);
			expect(entry.ctrlKey).toBe(false);
			expect(entry.altKey).toBe(false);
		}
	});

	test("an unknown modifier is refused by name", async () => {
		const fake = testPage();
		const seen = recordPointerEvents(fake);
		const commands = commandsOf(fake);
		const attempt = commands.drag({
			from: BOX,
			to: { x: 40, y: 120 },
			modifiers: ["hyper" as TestingModifierName],
		});
		const error = await attempt.catch((caught: unknown) => caught);
		expect(error).toBeInstanceOf(Error);
		expect((error as { code?: unknown }).code).toBe("bad-request");
		expect((error as Error).message).toContain('unknown modifier "hyper"');
		expect(seen).toEqual([]);
		await expect(
			commands.pointerDown({ ...BOX, modifiers: ["hyper" as TestingModifierName] }),
		).rejects.toThrow('unknown modifier "hyper"');
	});

	test("no modifiers means every flag is false, which is today's behaviour", async () => {
		const fake = testPage();
		const seen = recordPointerEvents(fake);
		const commands = commandsOf(fake);
		await commands.pointerDown({ ...BOX });
		await commands.pointerMove({ ...BOX });
		await commands.pointerUp({ ...BOX });
		await commands.drag({ from: BOX, to: { x: 40, y: 120 }, steps: 2 });
		expect(seen.length).toBeGreaterThan(0);
		for (const entry of seen) {
			expect(entry).toEqual({
				type: entry.type,
				shiftKey: false,
				metaKey: false,
				ctrlKey: false,
				altKey: false,
			});
		}
	});
});
