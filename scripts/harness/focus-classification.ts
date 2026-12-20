/**
 * Which scripts under `scripts/` a GUI-launch classification owes: the ones that can put a window
 * on the human's screen (`LAUNCHERS`, every one of which must arm `guardFocus()`), and every other
 * top-level script with the reason it cannot. Split out of `focus-callers.ts` when that file hit the
 * 200-line cap; the detector and the arming rules stay there.
 */

/** Every script that launches or activates a GUI app, so every one must call `guardFocus()`. */
export const LAUNCHERS = [
	"demo.ts",
	"e2e-capability.ts",
	"e2e-browser.ts",
	"e2e-dev-binary.ts",
	"e2e-dev-react.ts",
	"e2e-dev-size.ts",
	"e2e-dev.ts",
	"e2e-dogear.ts",
	"e2e-fullscreen.ts",
	"e2e-logs.ts",
	"e2e-media.ts",
	"e2e-native.ts",
	"e2e-occlusion.ts",
	"e2e-notes.ts",
	"e2e-notify.ts",
	"e2e-parity.ts",
	"e2e-preview.ts",
	"e2e-single.ts",
	"e2e-test-command.ts",
	"e2e-window.ts",
	"e2e-wrap-offline.ts",
	"e2e-wrap-page.ts",
	"e2e-wrap-appearance.ts",
	"e2e.ts",
	"capture-occlusion-probe.ts",
	"capture-prime-probe.ts",
	"first-run.ts",
	"probe-capture-detach.ts",
	"probe-capture-offscreen.ts",
	"probe-capture-hold.ts",
	"probe-capture-prime.ts",
	"probe-focus-control.ts",
	"probe-tray.ts",
];

/** Why a script under `scripts/` cannot take the screen. Every remaining `.ts` must appear here. */
export const EXEMPT: { reason: string; files: string[] }[] = [
	{
		reason: "another platform's suite: it runs a Linux or Windows binary and never a macOS window",
		files: [
			"e2e-appimage.ts",
			"e2e-linux.ts",
			"e2e-package-nsis.ts",
			"linux-gtk-quit.ts",
			"linux-smoke.ts",
			"windows-smoke.ts",
		],
	},
	{
		reason: "builds or packages only: a bundle, a dmg or an extension is produced, never launched",
		files: ["build-standalone.ts", "e2e-package.ts", "native-extensions.ts"],
	},
	{
		reason: "a fixture or a decoder: it writes text, decodes a PNG or serves a stub page, and never opens a window",
		files: [
			"browser/wrap-appearance-color.ts",
			"browser/wrap-appearance-fixture.ts",
			"browser/wrap-stub.ts",
		],
	},
	{
		reason: "shim build helpers: they compile C against SDK frameworks and dlopen the result to read symbols, never opening a window, activating an app or creating an AppKit view",
		files: [
			"build-native.ts",
			"build-native/pe-exports.ts",
			"build-native/plan.ts",
			"build-native/verify.ts",
			"probe-shim-units.ts",
		],
	},
	{
		reason: "reads a registry, a tarball, a page or the tree; it launches no app",
		files: [
			"check-changelog.ts",
			"check-links.ts",
			"check-parity.ts",
			"check-skips.ts",
			"docs-coverage.ts",
			"e2e-parity-patterns.ts",
			"line-cap.ts",
			"release.ts",
			"skill.ts",
			"verify-cellar.ts",
			"verify-package.ts",
			"verify-release.ts",
		],
	},
	{
		reason: "drives a pty and a shell process only: no window or app is launched, so nothing takes the screen",
		files: ["e2e-pty.ts"],
	},
	{
		reason: "a module or a unit test, imported rather than run as a suite",
		files: [
			"build-native.pe.test.ts",
			"build-native.test.ts",
			"butter-sweep-commands.ts",
			"butter-sweep-focus.test.ts",
			"butter-sweep-focus.ts",
			"butter-sweep-helpers.ts",
			"butter-sweep-run.ts",
			"check-links.test.ts",
			"docs-reference-claims.test.ts",
			"docs-reference.test.ts",
			"e2e-test-command-dnd.ts",
			"e2e-test-command-drag.ts",
			"e2e-test-command-lib.ts",
			"e2e-test-command-wheel.ts",
			"e2e-detail.test.ts",
			"e2e-harness.ts",
			"e2e-parity-patterns.test.ts",
			"probe-capture-png.ts",
			"probe-capture-settle.ts",
			"probe-space-pages.ts",
			"probe-space-settle.ts",
			"space-probe.test.ts",
			"probe-shim-codegen-lib.ts",
			"test-all.test.ts",
			"test-files.test.ts",
			"wrap-offline-run.ts",
		],
	},
	{
		reason: "builds its window straight from the shim and never activates or orders it through LaunchServices, so the app it measures stays in the background; `guardFocus()` would activate one at exit, which is the focus theft this probe exists to avoid",
		files: [
			"probe-capture-window-state.ts",
			"probe-capture-fullscreen.ts",
			"probe-space-render.ts",
			"probe-scroll-frames.ts",
			"scroll-frames.ts",
			"scroll-frames-page.ts",
			"scroll-frames-surface.ts",
			"scroll-frames-hitch.ts",
			"scroll-frames-hitches.ts",
			"scroll-frames-measure.ts",
			"scroll-frames-drain.ts",
		],
	},
	{
		reason: "unit tests of pure arithmetic and parsing: they launch nothing, open no window and touch no AppKit surface",
		files: ["scroll-frames.test.ts", "scroll-frames-hitch.test.ts"],
	},
	{
		reason: "enumerates test files and runs the suite with bun test: it never launches a GUI app",
		files: ["test-all.ts", "test-files.ts", "test-preload.ts"],
	},
	{
		reason: "measures native symbol call cost through cc() and dlopen: it never opens a window, never calls activate, and no AppKit view is created",
		files: ["probe-shim-codegen.ts"],
	},
	{
		reason: "prints the shim lookup route through dlopen and TinyCC only: it opens no window, creates no AppKit view and never activates an app",
		files: ["probe-shim-origin.ts"],
	},
	{
		reason: "a unit test of two lists, the darwin lazy plugin names and the Butter case table: it reads names and arrays, builds no plugin and never launches a window",
		files: ["butter-sweep-names.test.ts"],
	},
	{
		reason: "a unit test that drives a GUI child under the prohibited activation policy, so the probe cannot raise its window: nothing takes the screen and no guard is needed",
		files: ["butter-sweep.test.ts"],
	},
	{
		reason: "the one activating probe: it runs a single AX row behind capture-then-restore, so the front is handed back after about a second and an exit-time guard would activate an app instead",
		files: ["butter-sweep-ax.test.ts"],
	},
	{
		reason: "unit-tests the sweep's activation strings and spawns one child with activation never, which cannot raise, so the frontmost app is asserted unchanged and no guard is needed",
		files: ["butter-sweep-activation.test.ts"],
	},
	{
		reason: "every window is off every display or alpha 0 with activate never, so no window can take the screen, and its own finally restores the frontmost app it captured",
		files: ["probe-eval-visibility-fixture.ts", "probe-eval-visibility.ts"],
	},
	{
		reason: "launches a built app with testing.activation none and asserts the frontmost app is unchanged; it never activates, so arming the guard would be the focus theft this probe exists to avoid",
		files: ["e2e-first-click.ts"],
	},
];
