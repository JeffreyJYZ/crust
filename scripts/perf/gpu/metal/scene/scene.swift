// The shared scene's instance maths and frame encoding, identical to `scene-spec.md`.
// Positions come from the CPU so `batched` (one instanced draw) and `unbatched` (2000 draws, each
// uploading its own transform) draw literally the same numbers.
import Foundation
import Metal

// The surface is a runtime size: the spec's 3600x2560 plus the two honest panel sizes this report covers.
var surfaceWidth = 3600
var surfaceHeight = 2560
let spriteCountMax = 2000
let particleCountMax = 6000
let spriteSize: Float = 48
let particleSize: Float = 8

/// The scene is centred on whatever surface is requested and every radius scales with `min(w, h)`, so
/// the same content cannot spill off a 1800x1200 window. At the spec's 3600x2560 the factor is 1.0, so
/// the parity frame is unchanged by the scaling.
@inline(__always) func sceneScale() -> Float { Float(min(surfaceWidth, surfaceHeight)) / 2560 }

/// 12 floats per instance, matching `Inst` in the MSL: rgba colour, pos, size, rotation, pad (48 bytes).
let instanceFloats = 12
@inline(__always) func spriteX(_ i: Int, _ f: Int) -> Float {
	Float(surfaceWidth) * 0.5
		+ 600 * sceneScale() * sin(0.013 * Float(f) + Float(i) * 0.11)
}
@inline(__always) func spriteY(_ i: Int, _ f: Int) -> Float {
	Float(surfaceHeight) * 0.5
		+ 420 * sceneScale() * cos(0.009 * Float(f) + Float(i) * 0.07)
}
@inline(__always) func spriteRot(_ i: Int, _ f: Int) -> Float {
	0.4 * sin(0.02 * Float(f) + Float(i))
}
@inline(__always) func particleRadius(_ i: Int, _ f: Int) -> Float {
	(60 + Float((i * 37 + f * 3) % 1400)) * sceneScale()
}
@inline(__always) func particleAngle(_ i: Int) -> Float { Float(i) * 0.618 }
@inline(__always) func particleAlpha(_ i: Int, _ f: Int) -> Float {
	0.3 + 0.2 * sin(0.05 * Float(f) + Float(i))
}
@inline(__always) func fract(_ v: Float) -> Float { v - v.rounded(.down) }

func fillSprites(_ out: UnsafeMutablePointer<Float>, _ count: Int, _ frame: Int) {
	for i in 0..<count {
		let o = out + i * instanceFloats
		o[0] = fract(Float(i) * 0.13)
		o[1] = fract(Float(i) * 0.29)
		o[2] = 0.55
		o[3] = 0.55
		o[4] = spriteX(i, frame)
		o[5] = spriteY(i, frame)
		o[6] = spriteSize
		o[7] = spriteSize
		o[8] = spriteRot(i, frame)
		o[9] = 0
		o[10] = 0
		o[11] = 0
	}
}

func fillParticles(_ out: UnsafeMutablePointer<Float>, _ count: Int, _ frame: Int) {
	for i in 0..<count {
		let r = particleRadius(i, frame)
		let a = particleAngle(i)
		let o = out + i * instanceFloats
		o[0] = 1
		o[1] = 0.75
		o[2] = 0.42
		o[3] = particleAlpha(i, frame)
		o[4] = Float(surfaceWidth) * 0.5 + r * cos(a)
		o[5] = Float(surfaceHeight) * 0.5 + r * sin(a)
		o[6] = particleSize
		o[7] = particleSize
		o[8] = 0
		o[9] = 0
		o[10] = 0
		o[11] = 0
	}
}

struct Scene {
	let queue: MTLCommandQueue
	let pipelines: ScenePipelines
	let sceneTarget: MTLTexture
	let bloomA: MTLTexture
	let bloomB: MTLTexture
	let finalTarget: MTLTexture
	let sprites: MTLBuffer
	let particles: MTLBuffer
	let sampler: MTLSamplerState
	let blurTexel: [Float]
}

func makeScene(_ device: MTLDevice) -> Scene? {
	guard let queue = device.makeCommandQueue() else { return nil }
	func texture(_ format: MTLPixelFormat, _ w: Int, _ h: Int) -> MTLTexture? {
		let d = MTLTextureDescriptor.texture2DDescriptor(
			pixelFormat: format, width: w, height: h, mipmapped: false)
		d.usage = [.renderTarget, .shaderRead]
		d.storageMode = .private
		return device.makeTexture(descriptor: d)
	}
	guard let scene = texture(.bgra8Unorm, surfaceWidth, surfaceHeight),
		let bloomA = texture(.rgba16Float, surfaceWidth / 2, surfaceHeight / 2),
		let bloomB = texture(.rgba16Float, surfaceWidth / 2, surfaceHeight / 2),
		let final = texture(.bgra8Unorm, surfaceWidth, surfaceHeight),
		let pipelines = makeScenePipelines(
			device, sceneFormat: .bgra8Unorm, bloomFormat: .rgba16Float)
	else { return nil }
	guard
		let sprites = device.makeBuffer(
			length: spriteCountMax * instanceFloats * 4, options: .storageModeShared),
		let particles = device.makeBuffer(
			length: particleCountMax * instanceFloats * 4, options: .storageModeShared)
	else { return nil }
	let sd = MTLSamplerDescriptor()
	sd.minFilter = .linear
	sd.magFilter = .linear
	sd.sAddressMode = .clampToEdge
	sd.tAddressMode = .clampToEdge
	guard let sampler = device.makeSamplerState(descriptor: sd) else { return nil }
	return Scene(
		queue: queue, pipelines: pipelines, sceneTarget: scene, bloomA: bloomA, bloomB: bloomB,
		finalTarget: final, sprites: sprites, particles: particles, sampler: sampler,
		// A texel of the half-resolution bloom target, not its size: 4 taps at 1/1800 of the image
		// either side. Passing 1800 here pinned every tap to the clamped edge and flattened the blur.
		blurTexel: [1 / Float(surfaceWidth / 2), 1 / Float(surfaceHeight / 2)])
}

enum Row: String, CaseIterable {
	case clear, quad, sprites500, sprites1000, sprites2000, batchedNoBloom, batched, unbatched

	var spriteCount: Int {
		switch self {
		case .sprites500: return 500
		case .sprites1000: return 1000
		case .sprites2000, .batchedNoBloom, .batched, .unbatched: return spriteCountMax
		default: return 0
		}
	}
	var bloom: Bool { self == .batched || self == .unbatched }
	var full: Bool { bloom || self == .batchedNoBloom }
	var particleCount: Int { full ? particleCountMax : 0 }
	var drawCalls: Int {
		switch self {
		case .clear: return 0
		case .quad: return 1
		case .unbatched: return 3 + spriteCountMax + 4
		case .batchedNoBloom: return 3
		default: return full ? 7 : 2
		}
	}
}

