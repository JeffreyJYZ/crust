// Metal limit ramps against examples/perf-probe/public/limit/spec.json: geometry, fill, draw calls.
// Forced completion per frame. Offscreen, never front, never activated. One JSON line per config.
import AppKit
import Darwin
import Metal
import QuartzCore

let width = 3600
let height = 2560

func note(_ message: String) { FileHandle.standardError.write(Data((message + "\n").utf8)) }

let axisIndex = CommandLine.arguments.firstIndex(of: "--axis")
let axis = axisIndex.flatMap { CommandLine.arguments.dropFirst($0 + 1).first } ?? "a"
let configs = axisConfigs(axis)

let tMain = stamp()
guard let device = MTLCreateSystemDefaultDevice(), let queue = device.makeCommandQueue()
else {
	note("no metal device")
	exit(3)
}
guard let pipelines = makePipelines(device) else {
	note("pipeline state failed")
	exit(5)
}

// Offscreen window, never front, never activated.
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let frameRect = NSRect(x: -4000, y: -4000, width: width / 2, height: height / 2)
let window = NSWindow(
	contentRect: frameRect, styleMask: .borderless, backing: .buffered, defer: false)
window.isReleasedWhenClosed = false
window.hasShadow = false
let view = NSView(frame: NSRect(origin: .zero, size: frameRect.size))
view.wantsLayer = true
let layer = CAMetalLayer()
layer.device = device
layer.pixelFormat = .bgra8Unorm
layer.framebufferOnly = true
layer.frame = view.bounds
layer.drawableSize = CGSize(width: width, height: height)
layer.maximumDrawableCount = 3
view.layer = layer
window.contentView = view
window.orderBack(nil)

// The ramp renders into a private texture of the same size, not into a drawable the layer still
// owns: a drawable that is never presented leaves each frame waiting on the compositor's read, which
// put a 0.4 to 0.9 ms floor under every cheap config and made 1000 quads read cheaper than 200.
// `--target drawable` measures that bridge for comparison.
let useDrawable = CommandLine.arguments.contains("--target")
let targetTexture: MTLTexture
if useDrawable {
	guard let drawable = layer.nextDrawable() else {
		note("nextDrawable nil")
		exit(7)
	}
	targetTexture = drawable.texture
} else {
	let descriptor = MTLTextureDescriptor.texture2DDescriptor(
		pixelFormat: .bgra8Unorm, width: width, height: height, mipmapped: false)
	descriptor.usage = [.renderTarget]
	descriptor.storageMode = .private
	guard let texture = device.makeTexture(descriptor: descriptor) else {
		note("target texture failed")
		exit(8)
	}
	targetTexture = texture
}
note("axis \(axis) start \(millis(tMain, stamp())) ms, load \(loadAverage()), target \(useDrawable ? "drawable" : "texture")")
runAxis(Ramps(queue: queue, target: targetTexture, pipelines: pipelines), axis: axis, configs: configs)
exit(0)
