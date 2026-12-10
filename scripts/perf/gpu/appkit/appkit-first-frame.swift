// Bare AppKit window floor: how much of crust's 536-568 ms first-frame floor is the window and how
// much is the webview content pipeline. Offscreen and never activated.
// Build: swiftc -O appkit-first-frame.swift -o build/appkit-ff -framework AppKit -framework QuartzCore
import AppKit
import QuartzCore

@inline(__always) private func upNs() -> UInt64 { clock_gettime_nsec_np(CLOCK_UPTIME_RAW) }

private func emit(_ line: String) {
	FileHandle.standardOutput.write(Data("\(line)\n".utf8))
}

final class FillView: NSView {
	override var isOpaque: Bool { true }
	override func draw(_ dirtyRect: NSRect) {
		NSColor(calibratedRed: 0.15, green: 0.35, blue: 0.85, alpha: 1).setFill()
		dirtyRect.fill()
	}
}

private func cpuNs() -> UInt64 {
	var usage = rusage()
	getrusage(RUSAGE_SELF, &usage)
	let user = UInt64(max(0, usage.ru_utime.tv_sec)) * 1_000_000 + UInt64(max(0, usage.ru_utime.tv_usec))
	let sys = UInt64(max(0, usage.ru_stime.tv_sec)) * 1_000_000 + UInt64(max(0, usage.ru_stime.tv_usec))
	return (user + sys) * 1000
}

private func readMode() -> String {
	for arg in CommandLine.arguments.dropFirst() where arg.hasPrefix("--") {
		return String(arg.dropFirst(2))
	}
	return "window-only"
}

// Stamp one: the first statement of main. Everything before it is exec and dyld.
let tMain = upNs()
emit("MAIN_NS \(tMain)")

let mode = readMode()
emit("MODE \(mode)")

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
emit("POLICY_NS \(upNs())")

let rect = NSRect(x: -12000, y: -12000, width: 900, height: 600)
let window = NSWindow(contentRect: rect, styleMask: [.borderless], backing: .buffered, defer: false)
window.isReleasedWhenClosed = false
window.hasShadow = false
let view = FillView(frame: NSRect(x: 0, y: 0, width: 900, height: 600))
if mode != "window-only" {
	window.contentView = view
}
let tOrdered = upNs()
window.orderBack(nil)
emit("ORDER_NS \(tOrdered)")

var pixel = "none"
var painted = 0
var tFrame = tOrdered

if mode == "draw" {
	// display() draws the view hierarchy into the backing store synchronously; no render server.
	view.needsDisplay = true
	window.display()
	tFrame = upNs()
} else if mode == "draw-layer" {
	// The path that reaches the render server: commit the layer tree, then one run-loop pass.
	window.contentView?.wantsLayer = true
	let fill = NSColor(calibratedRed: 0.15, green: 0.35, blue: 0.85, alpha: 1).cgColor
	window.contentView?.layer?.backgroundColor = fill
	view.needsDisplay = true
	CATransaction.flush()
	CFRunLoopRunInMode(CFRunLoopMode.defaultMode, 0, false)
	tFrame = upNs()
}

emit("FRAME_NS \(tFrame)")
emit("CPU_NS \(cpuNs())")

if mode != "window-only" {
	// Prove the draw landed offscreen rather than trusting a return from display(). The triplet is
	// diagnostic only: it goes through the display's device colour space, so only "not white" counts.
	if let rep = view.bitmapImageRepForCachingDisplay(in: view.bounds) {
		view.cacheDisplay(in: view.bounds, to: rep)
		let at = rep.colorAt(x: 16, y: 16)
		if let at, let rgb = at.usingColorSpace(.deviceRGB) {
			let r = rgb.redComponent
			let g = rgb.greenComponent
			let b = rgb.blueComponent
			painted = (r < 0.9 || g < 0.9 || b < 0.9) ? 1 : 0
			pixel = String(
				format: "%d,%d,%d",
				Int((r * 255).rounded()),
				Int((g * 255).rounded()),
				Int((b * 255).rounded()))
		}
	}
}

emit("PIXEL \(pixel)")
emit("PAINTED \(painted)")
emit("VISIBLE \(window.isVisible ? 1 : 0)")
emit("ONSCREEN \(window.occlusionState.contains(.visible) ? 1 : 0)")
emit("DONE_NS \(upNs())")

window.orderOut(nil)
exit(0)
