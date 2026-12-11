// Timing, percentile and readback helpers for the scene probe: forced-completion frame cost, the
// p50/p95/p99/max shape, load labelling, and frame-0 raw RGBA plus its SHA-256.
import CryptoKit
import CoreGraphics
import Foundation
import ImageIO
import Metal

@inline(__always) func stamp() -> UInt64 { clock_gettime_nsec_np(CLOCK_UPTIME_RAW) }

@inline(__always) func millis(_ from: UInt64, _ to: UInt64) -> Double {
	Double(to &- from) / 1_000_000
}

func pct(_ values: [Double], _ q: Double) -> Double {
	guard !values.isEmpty else { return -1 }
	let sorted = values.filter { $0.isFinite && $0 >= 0 }.sorted()
	guard !sorted.isEmpty else { return -1 }
	let i = max(0, min(sorted.count - 1, Int((q * Double(sorted.count)).rounded(.up)) - 1))
	return sorted[i]
}

func r3(_ v: Double) -> Double { (v * 1000).rounded() / 1000 }

/// ISO 8601 UTC, so every row carries the time it actually ran and freshness is provable.
func isoNow() -> String {
	let formatter = ISO8601DateFormatter()
	formatter.timeZone = TimeZone(secondsFromGMT: 0)
	formatter.formatOptions = [.withInternetDateTime]
	return formatter.string(from: Date())
}

func loadAverage() -> Double {
	var info = [Double](repeating: 0, count: 3)
	guard getloadavg(&info, 3) > 0 else { return -1 }
	return (info[0] * 100).rounded() / 100
}

func emitJSON(_ fields: [String: Any]) {
	guard let data = try? JSONSerialization.data(withJSONObject: fields, options: [.sortedKeys]),
		let text = String(data: data, encoding: .utf8)
	else { return }
	print(text)
}

/// One frame: encode every pass, commit, force completion. Returns encode ms, commit-to-complete ms
/// and GPU ms, so CPU encode is never folded into the GPU figure.
func measureFrame(
	_ scene: Scene, row: Row, frame: Int, into target: MTLTexture
) -> (encode: Double, wait: Double, gpu: Double)? {
	guard let buffer = scene.queue.makeCommandBuffer() else { return nil }
	let t0 = stamp()
	guard encode(scene, row: row, frame: frame, into: target, commandBuffer: buffer) >= 0
	else { return nil }
	let tEncode = stamp()
	buffer.commit()
	buffer.waitUntilCompleted()
	let tDone = stamp()
	return (
		millis(t0, tEncode), millis(tEncode, tDone),
		(buffer.gpuEndTime - buffer.gpuStartTime) * 1000
	)
}

/// Frame-0 readback: blit the private target into a shared staging texture and read it back as raw
/// RGBA, swapping BGRA to RGBA so the bytes match the spec. The blit is outside every timed frame.
func readbackRGBA(_ scene: Scene, target: MTLTexture) -> Data? {
	let d = MTLTextureDescriptor.texture2DDescriptor(
		pixelFormat: .bgra8Unorm, width: surfaceWidth, height: surfaceHeight, mipmapped: false)
	d.usage = [.shaderRead]
	d.storageMode = .shared
	guard let staging = scene.finalTarget.device.makeTexture(descriptor: d) else { return nil }
	guard let buffer = scene.queue.makeCommandBuffer(),
		let blit = buffer.makeBlitCommandEncoder()
	else { return nil }
	blit.copy(
		from: target, sourceSlice: 0, sourceLevel: 0,
		sourceOrigin: MTLOrigin(x: 0, y: 0, z: 0),
		sourceSize: MTLSize(width: surfaceWidth, height: surfaceHeight, depth: 1),
		to: staging, destinationSlice: 0, destinationLevel: 0,
		destinationOrigin: MTLOrigin(x: 0, y: 0, z: 0))
	blit.endEncoding()
	buffer.commit()
	buffer.waitUntilCompleted()

	let rowBytes = surfaceWidth * 4
	var rgba = Data(count: rowBytes * surfaceHeight)
	let ok = rgba.withUnsafeMutableBytes { raw -> Bool in
		guard let base = raw.baseAddress else { return false }
		staging.getBytes(
			base, bytesPerRow: rowBytes,
			from: MTLRegionMake2D(0, 0, surfaceWidth, surfaceHeight), mipmapLevel: 0)
		return true
	}
	if !ok { return nil }
	rgba.withUnsafeMutableBytes { raw in
		guard let base = raw.baseAddress?.assumingMemoryBound(to: UInt8.self) else { return }
		for p in stride(from: 0, to: rowBytes * surfaceHeight, by: 4) {
			let b = base[p]
			base[p] = base[p + 2]
			base[p + 2] = b
		}
	}
	return rgba
}

func digest(_ data: Data) -> String {
	SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
}

/// Raw readbacks are 35 MiB at this surface, so they go to a scratch path, never the repo.
func scratchReadbackPath() -> String {
	let tmp = ProcessInfo.processInfo.environment["TMPDIR"] ?? NSTemporaryDirectory()
	let dir = (tmp as NSString).appendingPathComponent("crust-scene")
	try? FileManager.default.createDirectory(
		atPath: dir, withIntermediateDirectories: true)
	return (dir as NSString)
		.appendingPathComponent("metal-batched-frame0-\(surfaceWidth)x\(surfaceHeight).rgba")
}

/// A downscaled PNG for human eyes: nearest-neighbour would alias 2000 tiny quads, so draw with
/// CoreGraphics' high interpolation into a smaller RGB context and let it average.
func writePNG(_ rgba: Data, to path: String, downscale: Int) -> Bool {
	let width = surfaceWidth
	let height = surfaceHeight
	let provider = CGDataProvider(data: rgba as CFData)
	guard let provider,
		let source = CGImage(
			width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32,
			bytesPerRow: width * 4, space: CGColorSpaceCreateDeviceRGB(),
			bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue),
			provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
	else { return false }
	let w = width / downscale
	let h = height / downscale
	guard let context = CGContext(
		data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
		space: CGColorSpaceCreateDeviceRGB(),
		bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
	else { return false }
	context.interpolationQuality = .high
	context.draw(source, in: CGRect(x: 0, y: 0, width: w, height: h))
	guard let scaled = context.makeImage() else { return false }
	let url = URL(fileURLWithPath: path) as CFURL
	guard let destination = CGImageDestinationCreateWithURL(url, "public.png" as CFString, 1, nil)
	else { return false }
	CGImageDestinationAddImage(destination, scaled, nil)
	return CGImageDestinationFinalize(destination)
}

