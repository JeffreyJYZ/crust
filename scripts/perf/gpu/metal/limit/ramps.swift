// Axis ramps from the spec (initial values, then x2 to the cap) plus continuation points past the
// cap on the axes where direct Metal does not cross 16.7 ms inside it. Axis "z" is the control:
// one clear pass and no draw, the floor every other row carries.
import Metal

func axisConfigs(_ axis: String) -> [Int] {
	switch axis {
	case "z":
		return [1]
	case "d":
		return [1, 2, 4, 8, 16, 64, 200]
	case "e":
		return [1, 200]
	case "b":
		return [1, 16, 64, 256, 1024, 2048, 4096]
	case "c":
		return [1, 10, 100, 1000, 10_000, 20_000, 40_000, 100_000, 200_000, 300_000]
	default:
		return [200, 1000, 5000, 20_000, 100_000, 200_000, 400_000, 800_000, 1_600_000, 3_200_000, 6_400_000]
	}
}

struct Ramps {
	let queue: MTLCommandQueue
	let target: MTLTexture
	let pipelines: Pipelines
}

func writeFloat(_ encoder: MTLRenderCommandEncoder, _ value: Float, vertex: Int, fragment: Int) {
	var v = value
	if vertex >= 0 { encoder.setVertexBytes(&v, length: 4, index: vertex) }
	if fragment >= 0 { encoder.setFragmentBytes(&v, length: 4, index: fragment) }
}

func writePair(_ encoder: MTLRenderCommandEncoder, _ x: Float, _ y: Float, index: Int) {
	let pair = [x, y]
	pair.withUnsafeBytes { raw in
		if let base = raw.baseAddress { encoder.setVertexBytes(base, length: 8, index: index) }
	}
}

func encodeFrame(_ ramps: Ramps, axis: String, config: Int, tick: Float)
	-> (MTLRenderCommandEncoder) -> Void
{
	return { encoder in
		switch axis {
		case "z":
			break
		case "d":
			encoder.setRenderPipelineState(ramps.pipelines.quad)
			writeFloat(encoder, tick, vertex: 0, fragment: 0)
			writePair(encoder, 3600, 2560, index: 1)
			writePair(encoder, 24, 16, index: 2)
			encoder.drawPrimitives(
				type: .triangleStrip, vertexStart: 0, vertexCount: 4, instanceCount: config)
		case "e":
			// Instanced draw through the *index* shader, to separate instancing from that pipeline.
			encoder.setRenderPipelineState(ramps.pipelines.index)
			writeFloat(encoder, tick, vertex: 1, fragment: 0)
			writePair(encoder, 3600, 2560, index: 2)
			writePair(encoder, 24, 16, index: 3)
			writeFloat(encoder, 0, vertex: 0, fragment: -1)
			encoder.drawPrimitives(
				type: .triangleStrip, vertexStart: 0, vertexCount: 4, instanceCount: config)
		case "b":
			var k = Int32(config)
			encoder.setRenderPipelineState(ramps.pipelines.fill)
			encoder.setFragmentBytes(&k, length: 4, index: 0)
			writeFloat(encoder, tick, vertex: -1, fragment: 1)
			encoder.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4)
		case "c":
			encoder.setRenderPipelineState(ramps.pipelines.index)
			writeFloat(encoder, tick, vertex: 1, fragment: 0)
			writePair(encoder, 3600, 2560, index: 2)
			writePair(encoder, 24, 16, index: 3)
			for draw in 0..<config {
				writeFloat(encoder, Float(draw), vertex: 0, fragment: -1)
				encoder.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4)
			}
		default:
			encoder.setRenderPipelineState(ramps.pipelines.quad)
			writeFloat(encoder, tick, vertex: 0, fragment: 0)
			writePair(encoder, 3600, 2560, index: 1)
			writePair(encoder, 24, 16, index: 2)
			encoder.drawPrimitives(
				type: .triangleStrip, vertexStart: 0, vertexCount: 4, instanceCount: config)
		}
	}
}

func runAxis(_ ramps: Ramps, axis: String, configs: [Int]) {
	for config in configs {
		var samples: [(Double, Double, Double)] = []
		var failure: String?
		var warmup = 3
		var tick: Float = 0
		let started = stamp()
		while samples.count < 30 {
			if samples.count >= 1, millis(started, stamp()) > 1_500 { break }
			guard
				let sample = measureFrame(
					queue: ramps.queue, target: ramps.target,
					body: encodeFrame(ramps, axis: axis, config: config, tick: tick))
			else {
				failure = "encoder refused"
				break
			}
			tick += 1
			if samples.isEmpty, sample.0 + sample.1 > 100 { warmup = 0 }
			samples.append(sample)
			if sample.0 + sample.1 > 2_000 {
				failure = "one frame over 2 s"
				break
			}
			if warmup == 0, samples.count >= 5 { break }
		}
		let measured = samples.count > warmup ? Array(samples.dropFirst(warmup)) : samples
		emitConfig(
			axis: axis, config: config,
			encode: measured.map(\.0), wait: measured.map(\.1), gpu: measured.map(\.2),
			error: failure)
	}
}
