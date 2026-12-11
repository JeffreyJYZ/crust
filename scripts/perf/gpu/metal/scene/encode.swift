// Frame encoding for the shared scene: one encoder for background, sprites and particles, then the
// bloom chain into half-float halves and an additive composite. `unbatched` uploads a transform per
// draw; `batched` is one instanced draw over the same CPU-built instance buffer.
import Foundation
import Metal

/// Encode one frame of `row` at frame index `f`, into `target`. Returns the draw-call count, or -1.
func encode(
	_ scene: Scene, row: Row, frame f: Int, into target: MTLTexture, commandBuffer: MTLCommandBuffer
) -> Int {
	let sprites = scene.sprites.contents()
		.bindMemory(to: Float.self, capacity: spriteCountMax * instanceFloats)
	let particles = scene.particles.contents()
		.bindMemory(to: Float.self, capacity: particleCountMax * instanceFloats)
	fillSprites(sprites, row.spriteCount, f)
	fillParticles(particles, row.particleCount, f)
	var u: [Float] = [Float(surfaceWidth), Float(surfaceHeight), 0, 0]
	var draws = 0

	func begin(_ tex: MTLTexture, clear: Bool) -> MTLRenderCommandEncoder? {
		let pass = MTLRenderPassDescriptor()
		pass.colorAttachments[0].texture = tex
		pass.colorAttachments[0].loadAction = clear ? .clear : .load
		pass.colorAttachments[0].storeAction = .store
		pass.colorAttachments[0].clearColor = MTLClearColor(red: 0.02, green: 0.02, blue: 0.03, alpha: 1)
		return commandBuffer.makeRenderCommandEncoder(descriptor: pass)
	}
	func drawSprites(_ e: MTLRenderCommandEncoder, instanceCount: Int, one: Bool) {
		e.setVertexBytes(&u, length: 16, index: 1)
		if one {
			e.setRenderPipelineState(scene.pipelines.spriteOne)
			for i in 0..<instanceCount {
				e.setVertexBytes(sprites + i * 8, length: 32, index: 0)
				e.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4)
				draws += 1
			}
		} else {
			e.setRenderPipelineState(scene.pipelines.sprite)
			e.setVertexBuffer(scene.sprites, offset: 0, index: 0)
			e.drawPrimitives(
				type: .triangleStrip, vertexStart: 0, vertexCount: 4, instanceCount: instanceCount)
			draws += 1
		}
	}

	if row == .clear {
		if let e = begin(target, clear: true) { e.endEncoding() }
		return 0
	}
	// Background, sprites and particles share one encoder: the spec budgets about 8 draws per frame.
	// Without bloom there is no composite, so the scene lands straight in the final target.
	guard let first = begin(row.bloom ? scene.sceneTarget : target, clear: true) else { return -1 }
	first.setRenderPipelineState(scene.pipelines.bg)
	first.setVertexBytes(&u, length: 16, index: 0)
	first.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4)
	draws += 1
	if row.spriteCount > 0 {
		drawSprites(first, instanceCount: row.spriteCount, one: row == .unbatched)
	}
	if row.full {
		first.setRenderPipelineState(scene.pipelines.particle)
		first.setVertexBytes(&u, length: 16, index: 1)
		first.setVertexBuffer(scene.particles, offset: 0, index: 0)
		first.drawPrimitives(
			type: .triangleStrip, vertexStart: 0, vertexCount: 4,
			instanceCount: row.particleCount)
		draws += 1
	}
	first.endEncoding()

	if !row.bloom { return draws }

	if let b = begin(scene.bloomA, clear: true) {
		b.setRenderPipelineState(scene.pipelines.bright)
		b.setFragmentTexture(scene.sceneTarget, index: 0)
		b.setFragmentSamplerState(scene.sampler, index: 0)
		b.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4)
		b.endEncoding()
		draws += 1
	}
	for (src, dst, axis) in [
		(scene.bloomA, scene.bloomB, 0), (scene.bloomB, scene.bloomA, 1),
	] {
		guard let e = begin(dst, clear: true) else { continue }
		e.setRenderPipelineState(axis == 0 ? scene.pipelines.blurH : scene.pipelines.blurV)
		e.setFragmentTexture(src, index: 0)
		e.setFragmentSamplerState(scene.sampler, index: 0)
		var texel = scene.blurTexel
		e.setFragmentBytes(&texel, length: 8, index: 0)
		e.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4)
		e.endEncoding()
		draws += 1
	}
	if let c = begin(target, clear: true) {
		c.setRenderPipelineState(scene.pipelines.composite)
		c.setFragmentTexture(scene.sceneTarget, index: 0)
		c.setFragmentTexture(scene.bloomA, index: 1)
		c.setFragmentSamplerState(scene.sampler, index: 0)
		c.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4)
		c.endEncoding()
		draws += 1
	}
	return draws
}
