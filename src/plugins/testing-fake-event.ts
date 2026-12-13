/**
 * The fake DOM event, including the pointer fields the pointer verbs record.
 */
export class FakeEvent {
	readonly type: string;
	readonly bubbles: boolean;
	/** Stamped by `FakeElement.dispatchEvent`, the way a real event knows its own target. */
	target: any;
	readonly clientX: number;
	readonly clientY: number;
	readonly key: string;
	readonly altKey: boolean;
	readonly ctrlKey: boolean;
	readonly metaKey: boolean;
	readonly shiftKey: boolean;
	readonly button: number;
	readonly buttons: number;
	readonly pointerId: number;
	readonly pointerType: string;
	defaultPrevented = false;

	constructor(type: string, init: Record<string, unknown> = {}) {
		this.type = type;
		this.bubbles = init.bubbles === true;
		this.clientX = typeof init.clientX === "number" ? init.clientX : 0;
		this.clientY = typeof init.clientY === "number" ? init.clientY : 0;
		this.key = typeof init.key === "string" ? init.key : "";
		this.altKey = init.altKey === true;
		this.ctrlKey = init.ctrlKey === true;
		this.metaKey = init.metaKey === true;
		this.shiftKey = init.shiftKey === true;
		this.button = typeof init.button === "number" ? init.button : 0;
		this.buttons = typeof init.buttons === "number" ? init.buttons : 0;
		this.pointerId = typeof init.pointerId === "number" ? init.pointerId : 0;
		this.pointerType = typeof init.pointerType === "string" ? init.pointerType : "mouse";
	}

	preventDefault(): void {
		this.defaultPrevented = true;
	}
}
