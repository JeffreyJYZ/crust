/**
 * The `crust:menu` test double, shared by the two menu suites: an adapter that records every build and
 * can fire a selection as AppKit would, plus a plugin context that records every event so a selection
 * is observable. One copy, so the suites cannot drift.
 */

import type { PluginContext } from "@/plugins/define.ts";
import type { MenuAdapter, MenuItemPlan } from "@/plugins/menu.ts";

export interface Fake extends MenuAdapter {
	readonly apps: MenuItemPlan[][];
	readonly contexts: {
		items: readonly MenuItemPlan[];
		x: number;
		y: number;
	}[];
	readonly resets: number;
	select(id: string): void;
}

/** An adapter that records every build and can fire a selection as AppKit would. */
export function fake(): Fake {
	const apps: MenuItemPlan[][] = [];
	const contexts: { items: readonly MenuItemPlan[]; x: number; y: number }[] = [];
	let resets = 0;
	let handler: ((id: string) => void) | undefined;
	return {
		apps,
		contexts,
		get resets() {
			return resets;
		},
		setAppMenu(items) {
			apps.push([...items]);
		},
		showContext(items, at) {
			contexts.push({ items: [...items], x: at.x, y: at.y });
		},
		reset() {
			resets++;
		},
		onSelect(next) {
			handler = next;
			return () => {
				handler = undefined;
			};
		},
		select(id) {
			handler?.(id);
		},
	};
}

/** A plugin context that records every event, so a selection is observable. */
export function recorder(): { ctx: PluginContext; events: [string, unknown][] } {
	const events: [string, unknown][] = [];
	return {
		ctx: { emit: (event, data) => events.push([event, data]) },
		events,
	};
}
