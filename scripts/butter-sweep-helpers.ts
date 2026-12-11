/**
 * Shapes, skip constants and the activation gate for the live Butter sweep, split out of
 * `butter-sweep-commands.ts` and `butter-sweep.test.ts` for the 200-line cap. The case table stays in
 * `butter-sweep-commands.ts`; the child source is `butter-sweep-child.ts`; the assertions stay in
 * `butter-sweep.test.ts`.
 */

export interface SweepCase {
	/** `plugin.command`, exactly as a page would invoke it. */
	command: string;
	/** Arguments, or undefined for a command that takes none. */
	args?: unknown;
	/** `window.label` needs a label or it refuses for want of the identity it exists to report. */
	window?: string;
	/** Set only when the command must not be driven; the text is why. */
	skip?: string;
}

export const NO_PERSON =
	"needs a person in front of the machine (a permission prompt or a system dialog), so a runner " +
	"cannot answer it; the plugin suite covers its refusal path instead";

/** Skip reasons named so the case table stays one line per case: what a runner must not do. */
export const NOTIFICATION_PERMISSION =
	"by design the notification itself raises the prompt, so this command refuses on purpose and always";
export const OPENER_URL = "launches the default browser, which a headless runner must not do";
export const OPENER_REVEAL =
	"opens a Finder window and steals focus from the person using the machine";
export const OPENER_PATH = "hands a path to LaunchServices, which may open any registered app";
export const UPDATER_INSTALL =
	"replaces the running bundle on disk, which would leave the sweep swapping its own app";
export const UPDATER_RELAUNCH =
	"re-executes the app, which kills the test runner before it can report";
export const MENU_CONTEXT = "opens a modal context menu that blocks until a person dismisses it";
export const DOWNLOADS_START =
	"starts a real network download into the app data root, which a runner must not touch";
export const SINGLE_INSTANCE =
	"the runtime claims this lock at launch and the runner holds it; a release here would free the harness's own claim";
export const AUTOSTART_ENABLE =
	"writes a RunAtLoad plist into the user's real ~/Library/LaunchAgents, which would add a login item on this machine; e2e:parity proves the write against a temp home";

/**
 * Whether this run activates the app: opt-in, exactly `CRUST_SWEEP_ACTIVATE=1`. Off by default
 * because an activating run raises two windows per sweep, and two focus thefts on the owner's screen
 * is enough to justify asking for it. When set, the restore wrapper (butter-sweep-focus.ts) captures
 * the frontmost app before the spawn and restores it after.
 */
export const sweepActivates = (env: Record<string, string | undefined> = process.env): boolean =>
	env.CRUST_SWEEP_ACTIVATE === "1";

/** The AX row's skip when activation is not opted in: a named reason, never a silent pass. */
export const AX_NEEDS_ACTIVATION =
	"needs the app active on its Space for AXWindows to list its window; set CRUST_SWEEP_ACTIVATE=1 to opt in (the macOS CI gate does)";

/** Where the sweep writes its i18n catalogue; the runner creates it beside the case table. */
export const LOCALES_DIR = ".sweep-tmp/locales";

/**
 * `clipboard.writeImage` takes real bytes, so a JSON case cannot carry them: this marker makes the
 * child substitute a 1x1 transparent PNG, the smallest real pasteboard write.
 */
export const PNG_MARKER = "sweep-png";

/**
 * `database.open` mints the handle (`db-1`, …), so a JSON case cannot name it ahead of time. The child
 * substitutes the value `open` returned; naming the file's `name` answers `unknown-handle`.
 */
export const DB_HANDLE_MARKER = "last-db";

/** An obscure hot key, registered then released, so no common binding is swallowed. */
export const SWEEP_SHORTCUT = "control+option+shift+f19";

/** A bundle id that cannot own a real LaunchAgent, so autostart touches no login item. */
export const SWEEP_BUNDLE_ID = "dev.crust.sweep.probe.absent";

export { childScript } from "./butter-sweep-child.ts";
