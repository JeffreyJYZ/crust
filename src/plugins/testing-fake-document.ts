/**
 * The fake page's document: the root a script queries, the element a point hits, and the page-level
 * scroll state `testing.scroll` reads back. Split from `testing-fake-dom.ts` so each file stays
 * inside the line cap without dropping a rule.
 */

import { FakeElement } from "./testing-fake-dom.ts";

export class FakeDocument {
	readonly body = new FakeElement("body");
	/** The root element, with a height so `window.scrollTo(0, height)` has somewhere to go. */
	readonly documentElement = new FakeElement("html");
	activeElement: FakeElement | null = null;
	readonly roots: FakeElement[] = [this.body];
	/** The page's own scroll offset; `window.scrollX`/`scrollY` read this. */
	readonly scroll = { x: 0, y: 0 };

	constructor() {
		// Appended children find their document through the body, so `focus()` can set activeElement.
		this.body.attach(this);
		this.documentElement.attach(this);
		this.documentElement.scrollHeight = 1000;
	}

	querySelector(selector: string): FakeElement | null {
		const walk = (node: FakeElement): FakeElement | null => {
			if (node.matches(selector)) return node;
			for (const child of node.children) {
				const found = walk(child);
				if (found) return found;
			}
			return null;
		};
		for (const root of this.roots) {
			const found = walk(root);
			if (found) return found;
		}
		return null;
	}

	elementFromPoint(x: number, y: number): FakeElement | null {
		const hit = (node: FakeElement): FakeElement | null => {
			const rect = node.getBoundingClientRect();
			const inside =
				x >= rect.left &&
				x <= rect.left + rect.width &&
				y >= rect.top &&
				y <= rect.top + rect.height;
			if (inside && node.tagName !== "BODY") return node;
			for (const child of node.children) {
				const found = hit(child);
				if (found) return found;
			}
			return null;
		};
		return hit(this.body);
	}

	dispatchEvent(): boolean {
		return true;
	}
}
