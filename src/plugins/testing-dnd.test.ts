/**
 * The four drag verbs against the fake page: the DOM event each dispatches, the files it puts on
 * the transfer, and the answer that reports what the page decided.
 */

import { describe, expect, test } from "bun:test";

import { createTestingPlugin } from "./testing";
import {
	FakeDocument,
	FakeDragEvent,
	FakeElement,
	type FakeEvent,
	fakeAdapter,
} from "./testing-fake";
import { testPage } from "./testing-fixture";

function dropZone() {
	const fake = fakeAdapter(new FakeDocument());
	const zone = new FakeElement("div", { id: "zone", class: "drop", "data-state": "idle" });
	zone.rect = { left: 0, top: 0, width: 100, height: 100 };
	fake.document.body.append(zone);
	return { fake, zone };
}

const FILES = [{ name: "a.txt", type: "text/plain", base64: btoa("alpha") }, { name: "b.bin" }];

const VERBS = [
	["dragEnter", "dragenter"],
	["dragOver", "dragover"],
	["dragLeave", "dragleave"],
	["drop", "drop"],
] as const;

describe("the four drag verbs", () => {
	for (const [command, type] of VERBS) {
		test(`${command} dispatches ${type} with the files on its transfer`, async () => {
			const { fake, zone } = dropZone();
			const seen: FakeEvent[] = [];
			zone.addEventListener(type, (event) => seen.push(event));
			const answer = await createTestingPlugin(fake.adapter).commands[command]({
				x: 20,
				y: 20,
				files: FILES,
			});
			expect(seen).toHaveLength(1);
			expect(seen[0]?.type).toBe(type);
			expect(seen[0]?.bubbles).toBe(true);
			const transfer = (seen[0] as FakeDragEvent).dataTransfer;
			expect(transfer.files.map((file) => file.name)).toEqual(["a.txt", "b.bin"]);
			expect(transfer.files[0]?.type).toBe("text/plain");
			expect(transfer.files[0]?.bytes).toEqual(new TextEncoder().encode("alpha"));
			expect(answer).toMatchObject({
				ok: true,
				type,
				defaultPrevented: false,
				files: 2,
				target: { tag: "DIV", id: "zone", class: "drop" },
				fake: true,
			});
		});
	}

	test("a drop answers what the page decided: preventDefault and its data state", async () => {
		const { fake, zone } = dropZone();
		zone.addEventListener("drop", (event) => {
			event.preventDefault();
			zone.setAttribute(
				"data-state",
				`dropped ${(event as FakeDragEvent).dataTransfer.files.length}`,
			);
		});
		const answer = await createTestingPlugin(fake.adapter).commands.drop({
			x: 20,
			y: 20,
			files: FILES,
		});
		expect(answer).toMatchObject({
			ok: true,
			type: "drop",
			defaultPrevented: true,
			files: 2,
			target: { tag: "DIV", id: "zone", class: "drop", data: { "data-state": "dropped 2" } },
		});
	});

	test("a point with nothing painted is `not-found`", async () => {
		const fake = testPage();
		const answer = await createTestingPlugin(fake.adapter).commands.dragEnter({
			x: 500,
			y: 500,
		});
		expect("code" in answer && answer.code).toBe("not-found");
	});

	test("a bad point or file entry is refused before any script reaches the page", async () => {
		const { fake } = dropZone();
		const commands = createTestingPlugin(fake.adapter).commands;
		await expect(commands.drop({ x: Number.NaN, y: 0 })).rejects.toThrow("numeric { x, y }");
		await expect(commands.drop({ x: 1, y: 1, files: [{ name: "" }] })).rejects.toThrow(
			"name must be a non-empty string",
		);
		await expect(
			commands.drop({ x: 1, y: 1, files: [{ name: "a", base64: "not base64!" }] }),
		).rejects.toThrow("not valid base64");
	});
});
