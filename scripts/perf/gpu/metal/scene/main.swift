// The shared complex scene on Metal: `batched` / `unbatched` plus controls, forced completion per
// frame, all offscreen. One JSON line for the run. Nothing is ordered front, activated or presented.
//   --mode cost|latency|parity   --row <row>   --frames N   --samples N
// `--visible` (paced mode) refuses unless CRUST_SCENE_VISIBLE=1 is in the environment.
import AppKit
import Darwin
import Foundation
import Metal
import QuartzCore

let args = CommandLine.arguments
func flag(_ name: String) -> String? {
	guard let at = args.firstIndex(of: "--\(name)"), args.count > at + 1 else { return nil }
	return args[at + 1]
}
let mode = flag("mode") ?? "cost"
let rowName = flag("row") ?? "batched"
let frames = Int(flag("frames") ?? "600") ?? 600
let samples = Int(flag("samples") ?? "200") ?? 200
let wantsVisible = args.contains("--visible")
// Surface is a run parameter. 3600x2560 is the shared spec's; 2560x1664 is this panel fullscreen and
// 1800x1200 is a game window, which is what a person would actually draw this scene at.
surfaceWidth = Int(flag("width") ?? "3600") ?? 3600
surfaceHeight = Int(flag("height") ?? "2560") ?? 2560

if wantsVisible, ProcessInfo.processInfo.environment["CRUST_SCENE_VISIBLE"] != "1" {
	FileHandle.standardError.write(Data("""
	refused: --visible needs CRUST_SCENE_VISIBLE=1 in the environment. The owner has not approved a \
	window on his screen, so every run here is offscreen at -4000,-4000 with orderBack and \
	activation policy .prohibited.

	""".utf8))
	exit(4)
}
let paced = mode == "paced"

guard let device = MTLCreateSystemDefaultDevice() else {
	emitJSON(["error": "no metal device", "mode": mode])
	exit(3)
}
guard let scene = makeScene(device) else {
	emitJSON(["error": "scene setup failed", "mode": mode])
	exit(5)
}

// Offscreen window, never front, never activated. Only the paced mode ever draws into it.
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let windowRect = NSRect(x: -4000, y: -4000, width: surfaceWidth / 2, height: surfaceHeight / 2)
let window = NSWindow(
	contentRect: windowRect, styleMask: .borderless, backing: .buffered, defer: false)
window.isReleasedWhenClosed = false
window.hasShadow = false
let view = NSView(frame: NSRect(origin: .zero, size: windowRect.size))
view.wantsLayer = true
let layer = CAMetalLayer()
layer.device = device
layer.pixelFormat = .bgra8Unorm
layer.framebufferOnly = true
layer.frame = view.bounds
layer.drawableSize = CGSize(width: surfaceWidth, height: surfaceHeight)
layer.displaySyncEnabled = paced
layer.maximumDrawableCount = 3
view.layer = layer
window.contentView = view
window.orderBack(nil)

let startLoad = loadAverage()
if mode == "parity" {
	guard let sample = measureFrame(scene, row: .batched, frame: 0, into: scene.finalTarget) else {
		emitJSON(["error": "parity frame failed", "mode": mode])
		exit(6)
	}
	let path = flag("readback") ?? scratchReadbackPath()
	let pngPath = flag("png") ?? ""
	guard let rgba = readbackRGBA(scene, target: scene.finalTarget) else {
		emitJSON(["error": "readback failed", "mode": mode])
		exit(7)
	}
	do {
		try rgba.write(to: URL(fileURLWithPath: path))
	} catch {
		emitJSON(["error": "raw readback unwritable at \(path)", "mode": mode])
		exit(7)
	}
	var pngWritten = false
	if !pngPath.isEmpty {
		pngWritten = writePNG(rgba, to: pngPath, downscale: 4)
	}
	emitJSON([
		"mode": "parity", "at": isoNow(), "row": "batched", "frame": 0,
		"surface": "\(surfaceWidth)x\(surfaceHeight)",
		"width": surfaceWidth, "height": surfaceHeight,
		"format": "raw RGBA, 8 bits per channel", "sha256": digest(rgba),
		"bytes": rgba.count, "path": path, "png": pngWritten ? pngPath : "",
		"pngDownscale": 4, "wallMs": r3(sample.encode + sample.wait),
		"loadBefore": startLoad, "loadAfter": loadAverage(),
	])
	exit(0)
}

if mode == "latency" {
	guard let row = Row(rawValue: rowName) else {
		emitJSON(["error": "unknown row \(rowName)"])
		exit(8)
	}
	var latencies: [Double] = []
	for i in 0..<samples {
		// The scene's own input handler, invoked programmatically: it stamps, then the next frame is
		// encoded and forced to completion. Measured handler -> frame complete, not OS input -> photon.
		let tHandler = stamp()
		guard measureFrame(scene, row: row, frame: i, into: scene.finalTarget) != nil else {
			continue
		}
		latencies.append(millis(tHandler, stamp()))
	}
	emitJSON([
		"mode": "latency", "at": isoNow(), "row": row.rawValue, "samples": latencies.count,
		"surface": "\(surfaceWidth)x\(surfaceHeight)",
		"width": surfaceWidth, "height": surfaceHeight,
		"label": "handler-to-frame-complete, not handler-to-present and not OS input to photon",
		"p50Ms": r3(pct(latencies, 0.5)), "p95Ms": r3(pct(latencies, 0.95)),
		"maxMs": r3(pct(latencies, 1.0)), "loadBefore": startLoad,
		"loadAfter": loadAverage(),
	])
	exit(0)
}

guard let row = Row(rawValue: rowName) else {
	emitJSON(["error": "unknown row \(rowName)"])
	exit(8)
}

if paced {
	var fields = runPaced(scene: scene, row: row, frames: frames, layer: layer)
	fields["loadBefore"] = startLoad
	emitJSON(fields)
	exit(0)
}

// cost: forced completion per frame, so no number here contains present cadence.
var encodeMs: [Double] = []
var waitMs: [Double] = []
var gpuMs: [Double] = []
let t0 = stamp()
for i in 0..<frames {
	guard let sample = measureFrame(scene, row: row, frame: i, into: scene.finalTarget) else {
		emitJSON(["error": "frame encoding refused", "mode": "cost", "row": row.rawValue])
		exit(9)
	}
	encodeMs.append(sample.encode)
	waitMs.append(sample.wait)
	gpuMs.append(sample.gpu)
}
let wall = zip(encodeMs, waitMs).map { $0 + $1 }
let wallP50 = pct(wall, 0.5)
emitJSON([
	"mode": "cost", "at": isoNow(), "row": row.rawValue, "frames": wall.count,
	"drawCalls": row.drawCalls, "sprites": row.spriteCount, "particles": row.particleCount,
	"surface": "\(surfaceWidth)x\(surfaceHeight)", "width": surfaceWidth, "height": surfaceHeight,
	"bloom": "rgba16Float half resolution, threshold 0.7, 9-tap separable",
	"encodeP50Ms": r3(pct(encodeMs, 0.5)), "encodeP95Ms": r3(pct(encodeMs, 0.95)),
	"waitP50Ms": r3(pct(waitMs, 0.5)), "waitP95Ms": r3(pct(waitMs, 0.95)),
	"gpuP50Ms": r3(pct(gpuMs, 0.5)), "gpuP95Ms": r3(pct(gpuMs, 0.95)),
	"wallP50Ms": r3(wallP50), "wallP95Ms": r3(pct(wall, 0.95)),
	"wallP99Ms": r3(pct(wall, 0.99)), "wallMaxMs": r3(pct(wall, 1.0)),
	"over16Ms": wall.filter { $0 > 16.7 }.count, "over33Ms": wall.filter { $0 > 33 }.count,
	"impliedFps": wallP50 > 0 ? (1000 / wallP50 * 10).rounded() / 10 : -1,
	"runMs": r3(millis(t0, stamp())), "loadBefore": startLoad, "loadAfter": loadAverage(),
])
exit(0)
