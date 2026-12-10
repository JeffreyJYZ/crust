// The approved visible run: 900x600 points, centred on the display, ordered front without activating,
// never key. Guarded by an O_EXCL lock at $TMPDIR/crust-visible.lock so two lanes can never be visible
// at once. Every exit path closes the window, drops the lock and restores the frontmost app.
import AppKit
import CoreGraphics
import Foundation
import Metal
import QuartzCore

let visibleLockPath = ((ProcessInfo.processInfo.environment["TMPDIR"] ?? NSTemporaryDirectory())
	as NSString).appendingPathComponent("crust-visible.lock")

/// O_EXCL create, so a second lane is refused rather than queued. Call before any window exists.
func acquireVisibleLock() -> Int32? {
	let fd = open(visibleLockPath, O_CREAT | O_EXCL | O_WRONLY, 0o600)
	guard fd >= 0 else { return nil }
	let line = "pid \(getpid()) at \(isoNow())\n"
	_ = line.withCString { write(fd, $0, strlen($0)) }
	return fd
}

func releaseVisibleLock(_ fd: Int32) {
	close(fd)
	unlink(visibleLockPath)
}

func describeLockHolder() -> String {
	(try? String(contentsOfFile: visibleLockPath, encoding: .utf8))?
		.trimmingCharacters(in: .whitespacesAndNewlines) ?? "unreadable"
}

/// Take the lock before any window or device exists, or exit saying who holds it. One stack at a time.
func takeVisibleLockOrExit() -> Int32 {
	guard let fd = acquireVisibleLock() else {
		FileHandle.standardError.write(Data("""
		refused: \(visibleLockPath) is held (\(describeLockHolder())). One visible stack at a time, \
		WebKit first; nothing was created and no window was opened.

		""".utf8))
		emitJSON([
			"mode": "paced", "refused": "visible lock held", "lock": visibleLockPath,
			"lockHolder": describeLockHolder(), "at": isoNow(),
		])
		exit(6)
	}
	return fd
}

func frontmostApp() -> NSRunningApplication? { NSWorkspace.shared.frontmostApplication }

/// Restore only when the run actually took focus, so a probe that never activated changes nothing.
func restoreFrontmost(_ captured: NSRunningApplication?) {
	guard let captured else { return }
	if NSWorkspace.shared.frontmostApplication?.processIdentifier == captured.processIdentifier {
		return
	}
	if #available(macOS 14, *) {
		captured.activate()
	} else {
		captured.activate(options: [.activateIgnoringOtherApps])
	}
}

/// A window that can be visible but can never take key or main focus, whatever is on screen.
final class BackOnlyWindow: NSWindow {
	override var canBecomeKey: Bool { false }
	override var canBecomeMain: Bool { false }
}


/// 10 seconds of paced frames. Dropped frames are counted against the display's refresh and the elapsed
/// window, never against a 16.7 ms guess, so a 120 Hz panel is not scored against 60 Hz math.
func runVisible(
	scene: Scene, row: Row, window: NSWindow, layer: CAMetalLayer, lockFD: Int32,
	seconds: Double = 10
) -> [String: Any] {
	let captured = frontmostApp()
	let frontBefore = captured?.localizedName ?? "unknown"
	let facts = displayFacts()
	var intervalMs: [Double] = []
	var presented: [Double] = []
	var submitted = 0
	let probe = PointerProbe(limit: 200)
	let lock = NSLock()

	defer {
		window.orderOut(nil)
		window.close()
		releaseVisibleLock(lockFD)
		restoreFrontmost(captured)
	}

	// Centred on the screen itself, ordered front without activating: visible over other windows,
	// never key and never frontmost.
	var origin = NSPoint.zero
	if let screen = NSScreen.main {
		let size = NSSize(width: CGFloat(surfaceWidth) / 2, height: CGFloat(surfaceHeight) / 2)
		origin = NSPoint(
			x: screen.frame.minX + (screen.frame.width - size.width) / 2,
			y: screen.frame.minY + (screen.frame.height - size.height) / 2)
		window.setFrame(NSRect(origin: origin, size: size), display: true)
	}
	// Floating so another app's frontmost window cannot occlude it: an occluded layer stops being
	// composited, presents nothing, and the run would measure a window nobody can see. Still never
	// activated, still cannot become key.
	window.level = .floating
	window.collectionBehavior.insert(.canJoinAllSpaces)
	layer.displaySyncEnabled = true
	window.orderFrontRegardless()

	// Three frames in flight at most, so the loop is paced by presentation instead of racing ahead.
	// Every wait is bounded: a layer that never presents must not hang the run or leave the window up.
	let inflight = DispatchSemaphore(value: 3)
	let started = Date()
	let deadline = started.addingTimeInterval(seconds)
	var tracked = Set<ObjectIdentifier>()
	var frame = 0
	var noPresent: String?
	while Date() < deadline {
		guard window.isVisible else { break }
		let remaining = max(0, deadline.timeIntervalSinceNow)
		if inflight.wait(timeout: .now() + remaining) == .timedOut { break }
		if presented.isEmpty, Date().timeIntervalSince(started) > 2 {
			noPresent = "no present within 2 s: the layer is not being composited"
			break
		}
		guard let buffer = scene.queue.makeCommandBuffer(), let drawable = layer.nextDrawable()
		else {
			inflight.signal()
			break
		}
		if frame < 200 { probe.handle() }
		guard encode(scene, row: row, frame: frame, into: drawable.texture, commandBuffer: buffer) >= 0
		else {
			inflight.signal()
			break
		}
		// One handler per drawable, attached the first time it is used. Attaching per frame accumulates
		// handlers on a recycled drawable, which double-counts presents and over-signals the semaphore.
		if !tracked.contains(ObjectIdentifier(drawable)) {
			tracked.insert(ObjectIdentifier(drawable))
			drawable.addPresentedHandler { presentedDrawable in
				lock.lock()
				// `presentedTime` reads 0 on this macOS, so the handler's own clock is the presentation
				// stamp. It fires when the frame is on screen, and this is labelled as handler time.
				let t = CACurrentMediaTime()
				_ = presentedDrawable
				if let last = presented.last { intervalMs.append((t - last) * 1000) }
				presented.append(t)
				probe.presented(t)
				lock.unlock()
				inflight.signal()
			}
		}
		buffer.present(drawable)
		buffer.commit()
		// The process never calls NSApplication.run, so nothing flushes CoreAnimation's transactions.
		// Without this drain the layer is composited for about two seconds and then stops presenting.
		CFRunLoopRunInMode(.defaultMode, 0, false)
		submitted += 1
		frame += 1
	}
	// Drain the last presents so counts and intervals are complete before the window closes.
	let drainUntil = Date().addingTimeInterval(0.25)
	while presented.count < submitted, Date() < drainUntil {
		CFRunLoopRunInMode(.defaultMode, 0.02, false)
	}

	let median = pct(intervalMs, 0.5)
	let first = presented.first ?? 0
	let last = presented.last ?? 0
	let elapsed = last > first ? last - first : 0
	let refresh = facts.refreshHz > 0 ? facts.refreshHz : 60
	let expected = elapsed * refresh
	let dropped = max(0, Int(expected.rounded()) - max(0, presented.count - 1))
	let frontAfter = frontmostApp()?.localizedName ?? "unknown"
	return [
		"mode": "paced", "at": isoNow(), "row": row.rawValue,
		"surface": "\(surfaceWidth)x\(surfaceHeight)",
		"points": "\(surfaceWidth / 2)x\(surfaceHeight / 2)",
		"windowOrigin": "\(Int(origin.x)),\(Int(origin.y))",
		"order": "front, never activated, cannot become key",
		"displayPoints": facts.points, "displayPixels": facts.pixels,
		"displayRefreshHz": r3(facts.refreshHz), "refreshSource": facts.source,
		"visibleSeconds": r3(seconds), "submitted": submitted, "presented": presented.count,
		"elapsedMs": r3(elapsed * 1000), "achievedFps": elapsed > 0 ? r3(Double(presented.count - 1) / elapsed) : -1,
		"expectedFrames": r3(expected),
		"intervalP50Ms": r3(median), "intervalP95Ms": r3(pct(intervalMs, 0.95)),
		"intervalP99Ms": r3(pct(intervalMs, 0.99)), "intervalMaxMs": r3(pct(intervalMs, 1.0)),
		"droppedVsRefresh": dropped,
		"jankOver2xMedian": intervalMs.filter { $0 > 2 * median }.count,
		"noPresent": noPresent ?? "",
		"latencySamples": probe.samples.count,
		"latencyP50Ms": r3(pct(probe.samples, 0.5)),
		"latencyP95Ms": r3(pct(probe.samples, 0.95)),
		"latencyLabel": "handler-to-present, excludes the OS event hop",
		"osHop": "unmeasured: needs a real click, synthesising input is banned",
		"lock": visibleLockPath, "lockReleased": true,
		"frontmostBefore": frontBefore, "frontmostAfter": frontAfter,
		"frontmostUnchanged": frontBefore == frontAfter,
	]
}
