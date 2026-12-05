/**
 * The fake adapter and event collector the `crust:browser` tests share. Kept out of the test files
 * so the popup group and the command group each read on their own, and so neither file crosses the
 * 200-line cap.
 */
import type {
	BrowserAdapter,
	BrowserBounds,
	BrowserExternalOutcome,
	BrowserOpenInput,
	BrowserState,
	BrowserUpdate,
} from "./browser-types";

export const ALLOWED = "http://127.0.0.1:4321";
export const BOUNDS: BrowserBounds = { x: 10, y: 20, width: 640, height: 400 };

export class FakeBrowser implements BrowserAdapter {
	opened: BrowserOpenInput[] = [];
	extended: string[] = [];
	state_: Record<string, BrowserState> = {};
	frames: Array<{ label: string; bounds: BrowserBounds }> = [];
	updates: Array<{ label: string; patch: BrowserUpdate }> = [];
	hidden: string[] = [];
	closed: string[] = [];
	externalAnswer: BrowserExternalOutcome = { opened: true };
	/** The decision each surface carries, keyed by label; what a platform would install on commit. */
	decisions = new Map<string, (url: string) => boolean>();
	/** Every URL a navigation tried to commit, allowed or refused, in order. */
	attempts: Array<{ label: string; url: string; allowed: boolean }> = [];

	open(input: BrowserOpenInput) {
		this.opened.push(input);
		if (input.onNavigate) this.decisions.set(input.label, input.onNavigate);
		this.state_[input.label] = {
			url: input.url,
			title: "Remote Title",
			loading: false,
			canGoBack: false,
			canGoForward: false,
		};
		return { ok: true as const, label: input.label };
	}
	navigate(label: string, url: string) {
		// A conforming adapter consults the decision even for a navigation the plugin asked for;
		// a native redirect reaches the same path without a plugin command in front of it.
		const committed = this.commit(label, url);
		return { ok: true as const, loaded: committed === url };
	}
	back(label: string) {
		const state = this.state_[label];
		if (state === undefined)
			return {
				ok: false as const,
				code: "not-found" as const,
				message: `browser.back: no surface called ${JSON.stringify(label)} is open`,
			};
		if (!state.canGoBack)
			return { ok: true as const, moved: false as const };
		state.canGoBack = false;
		return { ok: true as const, moved: true as const };
	}
	forward(label: string) {
		const state = this.state_[label];
		if (state === undefined)
			return {
				ok: false as const,
				code: "not-found" as const,
				message: `browser.forward: no surface called ${JSON.stringify(label)} is open`,
			};
		if (!state.canGoForward)
			return { ok: true as const, moved: false as const };
		state.canGoForward = false;
		return { ok: true as const, moved: true as const };
	}
	state(label: string) {
		const state = this.state_[label];
		return state === undefined ? null : { ok: true as const, ...state };
	}
	setBounds(label: string, bounds: BrowserBounds) {
		this.frames.push({ label, bounds });
		return { ok: true as const };
	}
	update(label: string, patch: BrowserUpdate) {
		if (this.state_[label] === undefined) {
			return {
				ok: false as const,
				code: "not-found" as const,
				message: `browser.update: no surface called ${JSON.stringify(label)} is open`,
			};
		}
		this.updates.push({ label, patch });
		if (patch.visible !== undefined) {
			const at = this.hidden.indexOf(label);
			if (!patch.visible && at < 0) this.hidden.push(label);
			if (patch.visible && at >= 0) this.hidden.splice(at, 1);
		}
		return { ok: true as const };
	}
	close(label: string) {
		this.closed.push(label);
		delete this.state_[label];
		return { ok: true as const, closed: true as const };
	}
	async capture(label: string) {
		return {
			ok: true as const,
			width: 600,
			height: 420,
			scale: 2,
			png: `shot-${label}`,
		};
	}
	external(url: string) {
		this.extended.push(url);
		return this.externalAnswer;
	}

	/**
	 * What a platform delegate does with a navigation or a redirect hop: ask the surface's decision,
	 * commit only when it allows, and leave the reported URL where it stopped. Returns the URL that
	 * actually committed (the last allowed one), so a test can prove a chain stopped at the foreign hop.
	 */
	commit(label: string, url: string): string | undefined {
		const decide = this.decisions.get(label);
		const allowed = decide === undefined ? false : decide(url);
		this.attempts.push({ label, url, allowed });
		if (!allowed) return undefined;
		const state = this.state_[label];
		if (state) state.url = url;
		return url;
	}
}

/** A `PluginContext` whose `emit` records instead of pushing to a stream. */
export function collector() {
	const events: Array<{ event: string; data: unknown }> = [];
	return {
		events,
		ctx: {
			emit: (event: string, data: unknown) => events.push({ event, data }),
		},
	};
}
