// Metal first-frame ceiling: three rows of the same binary.
// --device: device + command queue. --present: plus an offscreen NSWindow with a
// CAMetalLayer, one drawable, a clear pass, commit, present, waitUntilScheduled.
// --pipeline: --present plus makeLibrary(source:) and makeRenderPipelineState.
// One JSON object on stdout. Nothing is ordered front, activated or opened.
import AppKit
import Darwin
import Metal
import QuartzCore

let mslSource = """
#include <metal_stdlib>
using namespace metal;
vertex float4 v_main(uint vid [[vertex_id]]) {
	float2 p[3] = {float2(-1.0, -1.0), float2(3.0, -1.0), float2(-1.0, 3.0)};
	return float4(p[vid], 0.0, 1.0);
}
fragment float4 f_main() { return float4(0.2, 0.6, 0.4, 1.0); }
"""

@inline(__always) func stamp() -> UInt64 { clock_gettime_nsec_np(CLOCK_UPTIME_RAW) }

@inline(__always) func millis(_ from: UInt64, _ to: UInt64) -> Double {
	Double(to &- from) / 1_000_000
}

func wallUs() -> Double {
	var tv = timeval()
	gettimeofday(&tv, nil)
	return Double(tv.tv_sec) * 1_000_000 + Double(tv.tv_usec)
}

/// Kernel record of when this process was created, in wall microseconds.
func processStartWallUs() -> Double {
	var mib: [Int32] = [CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()]
	var info = kinfo_proc()
	var size = MemoryLayout<kinfo_proc>.stride
	guard sysctl(&mib, 4, &info, &size, nil, 0) == 0 else { return 0 }
	let tv = info.kp_proc.p_starttime
	return Double(tv.tv_sec) * 1_000_000 + Double(tv.tv_usec)
}

func emit(_ fields: [String: Any]) {
	let clean = fields.filter { !($0.value is Double && ($0.value as? Double ?? 0) < 0) }
	guard let data = try? JSONSerialization.data(withJSONObject: clean, options: [.sortedKeys]),
		let text = String(data: data, encoding: .utf8)
	else {
		FileHandle.standardError.write(Data("{\"error\":\"encode\"}\n".utf8))
		exit(2)
	}
	print(text)
}

let tMain = stamp()
let wallAtMain = wallUs()
let startWall = processStartWallUs()
let execToMainMs = startWall > 0 ? (wallAtMain - startWall) / 1000.0 : -1

let flags = Set(CommandLine.arguments.dropFirst())
let row: String
if flags.contains("--pipeline") {
	row = "pipeline"
} else if flags.contains("--present") {
	row = "present"
} else {
	row = "device"
}

var fields: [String: Any] = ["row": row, "execToMainMs": execToMainMs]

guard let device = MTLCreateSystemDefaultDevice() else {
	fields["error"] = "no metal device"
	emit(fields)
	exit(3)
}
let queue = device.makeCommandQueue()!
let tQueue = stamp()
fields["mainToQueueMs"] = millis(tMain, tQueue)
fields["device"] = device.name

if row == "device" {
	emit(fields)
	exit(0)
}

// AppKit first, so the window exists in the window server before a layer is asked
// for a drawable. `.prohibited` means the process can never become active.
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let frameRect = NSRect(x: -4000, y: -4000, width: 320, height: 240)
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
layer.drawableSize = CGSize(width: 320, height: 240)
view.layer = layer
window.contentView = view
window.orderBack(nil)
let tWindow = stamp()
fields["mainToWindowMs"] = millis(tMain, tWindow)

var libraryMs = -1.0
var pipelineStateMs = -1.0
var pipelineState: MTLRenderPipelineState?
if row == "pipeline" {
	let options = MTLCompileOptions()
	let tLib0 = stamp()
	guard let library = try? device.makeLibrary(source: mslSource, options: options) else {
		fields["error"] = "makeLibrary failed"
		emit(fields)
		exit(4)
	}
	libraryMs = millis(tLib0, stamp())
	let descriptor = MTLRenderPipelineDescriptor()
	descriptor.vertexFunction = library.makeFunction(name: "v_main")
	descriptor.fragmentFunction = library.makeFunction(name: "f_main")
	descriptor.colorAttachments[0].pixelFormat = .bgra8Unorm
	let tState0 = stamp()
	guard let state = try? device.makeRenderPipelineState(descriptor: descriptor) else {
		fields["error"] = "makeRenderPipelineState failed"
		emit(fields)
		exit(5)
	}
	pipelineState = state
	pipelineStateMs = millis(tState0, stamp())
	fields["libraryMs"] = libraryMs
	fields["pipelineStateMs"] = pipelineStateMs
}

// The surface: a drawable if the layer will mint one off screen, else a private
// render-target texture. No activation is required for either.
var surface = "drawable"
var drawable: CAMetalDrawable?
let tDrawable0 = stamp()
drawable = layer.nextDrawable()
let tDrawable = stamp()
fields["mainToDrawableMs"] = millis(tMain, tDrawable)
fields["drawableWaitMs"] = millis(tDrawable0, tDrawable)

var target: MTLTexture?
var targetSize = CGSize(width: 320, height: 240)
if let acquired = drawable {
	target = acquired.texture
	targetSize = CGSize(width: acquired.texture.width, height: acquired.texture.height)
} else {
	surface = "texture"
	let descriptor = MTLTextureDescriptor.texture2DDescriptor(
		pixelFormat: .bgra8Unorm, width: 320, height: 240, mipmapped: false)
	descriptor.usage = [.renderTarget]
	descriptor.storageMode = .private
	guard let texture = device.makeTexture(descriptor: descriptor) else {
		fields["error"] = "nextDrawable nil and no texture"
		fields["nextDrawableNil"] = true
		emit(fields)
		exit(6)
	}
	target = texture
}
fields["surface"] = surface

guard let commandBuffer = queue.makeCommandBuffer(), let texture = target else {
	fields["error"] = "command buffer"
	emit(fields)
	exit(7)
}
let pass = MTLRenderPassDescriptor()
pass.colorAttachments[0].texture = texture
pass.colorAttachments[0].loadAction = .clear
pass.colorAttachments[0].storeAction = .store
pass.colorAttachments[0].clearColor = MTLClearColor(red: 0.1, green: 0.2, blue: 0.3, alpha: 1.0)
guard let encoder = commandBuffer.makeRenderCommandEncoder(descriptor: pass) else {
	fields["error"] = "render encoder"
	emit(fields)
	exit(8)
}
if let state = pipelineState {
	encoder.setRenderPipelineState(state)
	encoder.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: 3)
}
encoder.endEncoding()
let tEncode = stamp()
if let acquired = drawable {
	commandBuffer.present(acquired)
}
commandBuffer.commit()
commandBuffer.waitUntilScheduled()
let tScheduled = stamp()
fields["mainToPresentMs"] = millis(tMain, tScheduled)
fields["encodeMs"] = millis(tDrawable, tEncode)
fields["commitToScheduledMs"] = millis(tEncode, tScheduled)
fields["execToPresentMs"] = execToMainMs >= 0 ? execToMainMs + millis(tMain, tScheduled) : -1
emit(fields)
exit(0)
