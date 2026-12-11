// Frontmost-app reads and restores, run as their own short-lived processes. A restore has to happen
// after the probe process has exited, because a dying app can take focus back; doing it inside the
// probe is what made the old restore unreliable.
import AppKit
import Foundation

func frontAppFields() -> [String: Any] {
	guard let app = NSWorkspace.shared.frontmostApplication else {
		return ["frontmost": "unknown", "bundleID": "", "pid": 0]
	}
	return [
		"frontmost": app.localizedName ?? "unknown",
		"bundleID": app.bundleIdentifier ?? "",
		"pid": Int(app.processIdentifier),
	]
}

/// Activate the app with this bundle id and report whether macOS accepted it, plus who is frontmost
/// after the attempt. `refused` is the honest answer when `activate()` returns false.
func activateApp(bundleID: String) -> [String: Any] {
	let matches = NSRunningApplication.runningApplications(withBundleIdentifier: bundleID)
	guard let target = matches.first else {
		var fields = frontAppFields()
		fields["requested"] = bundleID
		fields["activated"] = false
		fields["refused"] = "no running application with that bundle id"
		return fields
	}
	var activated = false
	if #available(macOS 14, *) {
		activated = target.activate()
	} else {
		activated = target.activate(options: [.activateIgnoringOtherApps])
	}
	var fields = frontAppFields()
	fields["requested"] = bundleID
	fields["activated"] = activated
	if !activated { fields["refused"] = "NSRunningApplication.activate returned false" }
	fields["restored"] = (fields["bundleID"] as? String) == bundleID
	return fields
}

/// Handles `--mode front` and `--mode activate` and exits. Returns false for every other mode.
@discardableResult
func handleFocusMode(_ mode: String, bundle: String?) -> Bool {
	guard mode == "front" || mode == "activate" else { return false }
	var fields = mode == "front" ? frontAppFields() : activateApp(bundleID: bundle ?? "")
	fields["mode"] = mode
	fields["at"] = isoNow()
	emitJSON(fields)
	exit(0)
}
