// Metal frame cost: 200 animated quads at 3600x2560, offscreen, three rows.
// --throughput: displaySyncEnabled false, 3 drawables, 2000 frames, CPU and GPU per frame
// --vsync:      displaySyncEnabled true, 5 s, presented frames, dropped frames, intervals
// --clear-only: one clear per frame, no draw, the control that isolates draw cost
// One JSON object on stdout. Nothing is ordered front or activated.
import AppKit
import Darwin
import Metal
import QuartzCore

let quads = 200
let pixelWidth = 3600
let pixelHeight = 2560
// Inst is 24 bytes (float2 align 8), so the Swift instance stride must be 6 floats.
let mslSource = """
#include <metal_stdlib>
using namespace metal;
struct Inst { float2 pos; float2 size; float phase; float pad; };
struct U { float t; float2 res; };
struct V { float4 pos [[position]]; float4 color; };
vertex V v_main(uint vid [[vertex_id]], uint iid [[instance_id]],
		constant Inst *inst [[buffer(0)]], constant U &u [[buffer(1)]]) {
	float2 unit[6] = {float2(-1,-1), float2(1,-1), float2(-1,1),
		float2(1,-1), float2(1,1), float2(-1,1)};
	Inst s = inst[iid];
	float a = s.phase + u.t * (0.7 + 0.01 * float(iid));
	float2 l = unit[vid] * s.size;
	float2 r = float2(l.x * cos(a) - l.y * sin(a), l.x * sin(a) + l.y * cos(a));
	float2 w = s.pos + r + float2(sin(u.t + s.phase), cos(u.t * 0.7 + s.phase)) * 60.0;
	V out;
	out.pos = float4(w / u.res * 2.0 - 1.0, 0.0, 1.0);
	out.color = float4(fract(s.phase), 0.5 + 0.5 * sin(s.phase), 0.6, 1.0);
	return out;
}
fragment float4 f_main(V in [[stage_in]]) { return in.color; }
"""

@inline(__always) func stamp() -> UInt64 { clock_gettime_nsec_np(CLOCK_UPTIME_RAW) }
@inline(__always) func millis(_ from: UInt64, _ to: UInt64) -> Double {
	Double(to &- from) / 1_000_000
}
func emit(_ fields: [String: Any]) {
	guard let data = try? JSONSerialization.data(withJSONObject: fields, options: [.sortedKeys]),
		let text = String(data: data, encoding: .utf8)
	else { exit(2) }
	print(text)
}

let flags = Set(CommandLine.arguments.dropFirst())
let row = flags.contains("--vsync") ? "vsync" : flags.contains("--clear-only") ? "clear-only" : "throughput"
let tMain = stamp()
var fields: [String: Any] = ["row": row]
func fail(_ message: String) -> Never {
	fields["error"] = message
	emit(fields)
	exit(3)
}
guard let device = MTLCreateSystemDefaultDevice(), let queue = device.makeCommandQueue()
else { fail("no metal device") }

// Offscreen window, never front, never activated.
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let frameRect = NSRect(x: -4000, y: -4000, width: pixelWidth / 2, height: pixelHeight / 2)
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
layer.drawableSize = CGSize(width: pixelWidth, height: pixelHeight)
layer.displaySyncEnabled = row == "vsync"
layer.maximumDrawableCount = 3
view.layer = layer
window.contentView = view
window.orderBack(nil)

var instances: [Float] = []
for i in 0..<quads {
	let px = Float(i % 20) * 160 + 80
	let py = Float(i / 20) * 240 + 120
	instances.append(contentsOf: [px, py, 60, 40, Float(i) * 0.37, 0])
}
guard
	let instanceBuffer = device.makeBuffer(
		bytes: instances, length: instances.count * MemoryLayout<Float>.stride,
		options: .storageModeShared)
else { fail("instance buffer") }

var pipeline: MTLRenderPipelineState?
if row != "clear-only" {
	guard let library = try? device.makeLibrary(source: mslSource, options: MTLCompileOptions())
	else { fail("makeLibrary") }
	let descriptor = MTLRenderPipelineDescriptor()
	descriptor.vertexFunction = library.makeFunction(name: "v_main")
	descriptor.fragmentFunction = library.makeFunction(name: "f_main")
	descriptor.colorAttachments[0].pixelFormat = .bgra8Unorm
	guard let state = try? device.makeRenderPipelineState(descriptor: descriptor)
	else { fail("makeRenderPipelineState") }
	pipeline = state
}

let semaphore = DispatchSemaphore(value: 3)
let group = DispatchGroup()
let sync = DispatchQueue(label: "frame.sync")
var cpuPerFrame: [Double] = []
var gpuPerFrame: [Double] = []
var acquireMs: [Double] = []
var intervals: [Double] = []
var lastStart: UInt64 = 0
var presented = 0
var submitted = 0

func encodeFrame(_ time: Float, _ drawable: CAMetalDrawable) -> Bool {
	guard let commandBuffer = queue.makeCommandBuffer() else { return false }
	let pass = MTLRenderPassDescriptor()
	pass.colorAttachments[0].texture = drawable.texture
	pass.colorAttachments[0].loadAction = .clear
	pass.colorAttachments[0].storeAction = .store
	pass.colorAttachments[0].clearColor = MTLClearColor(red: 0.05, green: 0.06, blue: 0.08, alpha: 1)
	guard let encoder = commandBuffer.makeRenderCommandEncoder(descriptor: pass) else {
		return false
	}
	if let state = pipeline, row != "clear-only" {
		let uniforms: [Float] = [time, Float(pixelWidth), Float(pixelHeight)]
		encoder.setRenderPipelineState(state)
		encoder.setVertexBuffer(instanceBuffer, offset: 0, index: 0)
		uniforms.withUnsafeBytes { raw in
			if let base = raw.baseAddress { encoder.setVertexBytes(base, length: 12, index: 1) }
		}
		encoder.drawPrimitives(
			type: .triangle, vertexStart: 0, vertexCount: 6, instanceCount: quads)
	}
	encoder.endEncoding()
	group.enter()
	commandBuffer.addCompletedHandler { buffer in
		let gpu = (buffer.gpuEndTime - buffer.gpuStartTime) * 1000.0
		sync.sync {
			if gpu > 0 { gpuPerFrame.append(gpu) }
			presented += 1
		}
		semaphore.signal()
		group.leave()
	}
	commandBuffer.present(drawable)
	commandBuffer.commit()
	return true
}

let tLoop0 = stamp()
let maxFrames = row == "vsync" ? 100_000 : 2000
let deadline = tLoop0 + (row == "vsync" ? 5_000_000_000 : 120_000_000_000)
var frameIndex = 0
while frameIndex < maxFrames {
	let tStart = stamp()
	semaphore.wait()
	if tStart > deadline { semaphore.signal(); break }
	let drawableStart = stamp()
	guard let drawable = layer.nextDrawable() else { semaphore.signal(); break }
	let drawableDone = stamp()
	if !encodeFrame(Float(frameIndex) * 0.016, drawable) {
		semaphore.signal()
		break
	}
	let committed = stamp()
	acquireMs.append(millis(drawableStart, drawableDone))
	cpuPerFrame.append(millis(drawableDone, committed))
	if lastStart > 0 { intervals.append(millis(lastStart, tStart)) }
	lastStart = tStart
	submitted += 1
	frameIndex += 1
}
group.wait()
let tLoop1 = stamp()

let wallMs = millis(tLoop0, tLoop1)
emit(
	frameSummary(
		row: row, submitted: submitted, presented: presented, wallMs: wallMs,
		cpu: cpuPerFrame, gpu: gpuPerFrame, acquire: acquireMs, intervals: intervals,
		displaySync: layer.displaySyncEnabled, drawables: layer.maximumDrawableCount,
		quads: row == "clear-only" ? 0 : quads, execToStartMs: millis(tMain, tLoop0)))
exit(0)
