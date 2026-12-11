// Display facts and the pointer probe, kept apart from the visible run so the run file stays readable.
import AppKit
import CoreGraphics
import Foundation
import QuartzCore

/// The display's own numbers, so a slow panel is never mistaken for a slow renderer.
struct DisplayFacts {
	let refreshHz: Double
	let pixels: String
	let points: String
	let source: String
}

func displayFacts() -> DisplayFacts {
	let screen = NSScreen.main
	let pointSize = screen?.frame.size ?? NSSize(width: 0, height: 0)
	var refresh = 0.0
	var pixels = "unknown"
	var source = "unknown"
	if let mode = CGDisplayCopyDisplayMode(CGMainDisplayID()) {
		refresh = mode.refreshRate
		pixels = "\(mode.width)x\(mode.height)"
		source = "CGDisplayCopyDisplayMode"
	}
	if refresh <= 0, let screen {
		refresh = Double(screen.maximumFramesPerSecond)
		source = "NSScreen.maximumFramesPerSecond"
	}
	return DisplayFacts(
		refreshHz: refresh, pixels: pixels,
		points: "\(Int(pointSize.width))x\(Int(pointSize.height))", source: source)
}

/// The app's own pointer handler, invoked programmatically: it stamps on entry, and the next presented
/// frame stamps again. Both ends use `CACurrentMediaTime`, the clock WebKit's presented times use.
final class PointerProbe {
	private(set) var samples: [Double] = []
	private var pending = 0
	private let limit: Int
	private var handler: Double = 0

	init(limit: Int) { self.limit = limit }

	func handle() {
		handler = CACurrentMediaTime()
		if samples.count + pending < limit { pending += 1 }
	}

	func presented(_ seconds: Double) {
		guard pending > 0 else { return }
		pending -= 1
		let ms = (seconds - handler) * 1000
		if ms >= 0 { samples.append(ms) }
	}
}
