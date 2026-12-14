/** The fake Linux backend both platform test files share: records every call and keeps its own
 *  open-window set, so a test asserts what the platform asked for instead of what GTK did. */
import type { LinuxBackend } from "./index.ts";

export function fakeBackend(overrides: Partial<LinuxBackend> = {}) {
	const calls = {
		load: 0,
		iterate: 0,
		quit: 0,
		urls: [] as string[],
		destroyed: [] as bigint[],
	};
	const open = new Set<bigint>();
	let next = 100n;
	const backend: LinuxBackend = {
		load() {
			calls.load++;
		},
		iterate() {
			calls.iterate++;
			return true;
		},
		createWindow(_options, url) {
			calls.urls.push(url);
			const win = next++;
			open.add(win);
			return { win, web: win + 1000n, box: win + 2000n, url };
		},
		placeWebview: () => true,
		isOpen(win) {
			return open.has(win);
		},
		destroy(win) {
			calls.destroyed.push(win);
			open.delete(win);
		},
		quit() {
			calls.quit++;
		},
		...overrides,
	};
	return { backend, calls, close: (win: bigint) => open.delete(win) };
}
