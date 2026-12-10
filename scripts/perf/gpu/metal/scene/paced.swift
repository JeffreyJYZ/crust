// Paced mode: the only path that presents, and it is gated behind --visible plus CRUST_SCENE_VISIBLE=1
// because the owner has not approved a window on his screen. Diagnostic only, never a gate step.
import AppKit
import Foundation
import Metal
import QuartzCore

func runPaced(scene: Scene, row: Row, frames: Int, layer: CAMetalLayer) -> [String: Any] {
	var intervals: [Double] = []
	var last: UInt64 = 0
	var presented = 0
	let group = DispatchGroup()
	let sync = DispatchQueue(label: "scene.paced")
	for i in 0..<frames {
		guard let drawable = layer.nextDrawable(), let buffer = scene.queue.makeCommandBuffer()
		else { break }
		let t = stamp()
		guard encode(scene, row: row, frame: i, into: drawable.texture, commandBuffer: buffer) >= 0
		else { break }
		group.enter()
		buffer.addCompletedHandler { _ in
			sync.sync { presented += 1 }
			group.leave()
		}
		buffer.present(drawable)
		buffer.commit()
		if last > 0 { intervals.append(millis(last, t)) }
		last = t
	}
	group.wait()
	return [
		"mode": "paced", "at": isoNow(), "row": row.rawValue, "frames": frames,
		"surface": "\(surfaceWidth)x\(surfaceHeight)",
		"presented": presented,
		"intervalP50Ms": r3(pct(intervals, 0.5)), "intervalP95Ms": r3(pct(intervals, 0.95)),
		"note": "offscreen cadence throttles; paced is diagnostic, never a gate step",
		"loadAfter": loadAverage(),
	]
}
