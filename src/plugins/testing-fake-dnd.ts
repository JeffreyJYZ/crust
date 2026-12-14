/**
 * The drag-and-drop globals a `testing` drag script builds: `DataTransfer`, its item list,
 * `File` and `DragEvent`. Enough of each for the real script to run unchanged, no more.
 */

import { FakeEvent } from "./testing-fake-event.ts";

/** A file made from bytes, the way `new File([bytes], name, { type })` is. */
export class FakeFile {
	readonly name: string;
	readonly type: string;
	readonly bytes: Uint8Array;

	constructor(parts: (Uint8Array | string)[], name: string, options: { type?: string } = {}) {
		this.name = name;
		this.type = options.type ?? "";
		const chunks = parts.map((part) =>
			typeof part === "string" ? new TextEncoder().encode(part) : part,
		);
		const length = chunks.reduce((total, chunk) => total + chunk.length, 0);
		const bytes = new Uint8Array(length);
		let offset = 0;
		for (const chunk of chunks) {
			bytes.set(chunk, offset);
			offset += chunk.length;
		}
		this.bytes = bytes;
	}
}

/** `DataTransfer.items`: the one add a drag script calls, and what it collected. */
export class FakeDataTransferItemList {
	readonly added: FakeFile[] = [];

	add(file: FakeFile): void {
		this.added.push(file);
	}

	get length(): number {
		return this.added.length;
	}
}

export class FakeDataTransfer {
	readonly itemList = new FakeDataTransferItemList();

	get items(): FakeDataTransferItemList {
		return this.itemList;
	}

	get files(): FakeFile[] {
		return this.itemList.added;
	}
}

/** The event a drag script dispatches: a FakeEvent carrying its transfer. */
export class FakeDragEvent extends FakeEvent {
	readonly dataTransfer: FakeDataTransfer;

	constructor(type: string, init: Record<string, unknown> = {}) {
		super(type, init);
		this.dataTransfer =
			init.dataTransfer instanceof FakeDataTransfer
				? init.dataTransfer
				: new FakeDataTransfer();
	}
}
