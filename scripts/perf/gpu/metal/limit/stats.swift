// Summary arithmetic and the forced-completion frame timer for the limit ramps.
import Foundation
import Metal

@inline(__always) func stamp() -> UInt64 { clock_gettime_nsec_np(CLOCK_UPTIME_RAW) }

@inline(__always) func millis(_ from: UInt64, _ to: UInt64) -> Double {
	Double(to &- from) / 1_000_000
}

/// One frame into the same offscreen target: encode, commit, force completion.
/// Returns (encode ms, commit-to-complete ms, GPU ms).
func measureFrame(
	queue: MTLCommandQueue, target: MTLTexture, body: (MTLRenderCommandEncoder) -> Void
) -> (Double, Double, Double)? {
	guard let commandBuffer = queue.makeCommandBuffer() else { return nil }
	let pass = MTLRenderPassDescriptor()
	pass.colorAttachments[0].texture = target
	pass.colorAttachments[0].loadAction = .clear
	pass.colorAttachments[0].storeAction = .store
	pass.colorAttachments[0].clearColor = MTLClearColor(red: 0.05, green: 0.06, blue: 0.08, alpha: 1)
	guard let encoder = commandBuffer.makeRenderCommandEncoder(descriptor: pass) else { return nil }
	let t0 = stamp()
	body(encoder)
	encoder.endEncoding()
	let tEncode = stamp()
	commandBuffer.commit()
	commandBuffer.waitUntilCompleted()
	let tDone = stamp()
	return (
		millis(t0, tEncode), millis(tEncode, tDone),
		(commandBuffer.gpuEndTime - commandBuffer.gpuStartTime) * 1000
	)
}

func pct(_ values: [Double], _ q: Double) -> Double {
	guard !values.isEmpty else { return -1 }
	let i = min(values.count - 1, Int((q * Double(values.count)).rounded(.up)) - 1)
	return values[max(0, i)]
}

func r3(_ value: Double) -> Double { (value * 1000).rounded() / 1000 }

/// One-minute load average, so every axis run can be labelled.
func loadAverage() -> Double {
	var info = [Double](repeating: 0, count: 3)
	guard getloadavg(&info, 3) > 0 else { return -1 }
	return (info[0] * 100).rounded() / 100
}

/// One JSON line per config: encode (CPU) cost, forced-completion wait, GPU time, implied fps.
func emitConfig(
	axis: String, config: Int, encode: [Double], wait: [Double], gpu: [Double], error: String? = nil
) {
	let wall = zip(encode, wait).map { $0 + $1 }
	let wallP50 = pct(wall.sorted(), 0.5)
	var fields: [String: Any] = [
		"axis": axis,
		"config": config,
		"frames": encode.count,
		"encodeP50Ms": encode.isEmpty ? -1 : r3(pct(encode.sorted(), 0.5)),
		"encodeP95Ms": encode.isEmpty ? -1 : r3(pct(encode.sorted(), 0.95)),
		"waitP50Ms": wait.isEmpty ? -1 : r3(pct(wait.sorted(), 0.5)),
		"waitP95Ms": wait.isEmpty ? -1 : r3(pct(wait.sorted(), 0.95)),
		"wallP50Ms": wallP50 < 0 ? -1 : r3(wallP50),
		"wallP95Ms": wall.isEmpty ? -1 : r3(pct(wall.sorted(), 0.95)),
		"gpuP50Ms": gpu.isEmpty ? -1 : r3(pct(gpu.sorted(), 0.5)),
		"gpuP95Ms": gpu.isEmpty ? -1 : r3(pct(gpu.sorted(), 0.95)),
		"impliedFps": wallP50 > 0 ? (1000 / wallP50 * 10).rounded() / 10 : -1,
	]
	if let error { fields["error"] = error }
	guard let data = try? JSONSerialization.data(withJSONObject: fields, options: [.sortedKeys]),
		let text = String(data: data, encoding: .utf8)
	else { return }
	print(text)
}
