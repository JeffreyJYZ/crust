// MSL mirroring examples/perf-probe/public/limit/spec.json exactly: 24x16 device-pixel quads at
// mod(fi*17, 3600), mod(fi*13, 2560), angle tick*0.017 + fi*0.37, y flipped, uv colour; a fill quad
// with K dependent iterations per pixel; and a D-draw path whose only per-draw write is uIndex.
import Metal

let mslSource = """
#include <metal_stdlib>
using namespace metal;
struct V { float4 pos [[position]]; float2 uv; };
float2 stripCorner(uint vid) {
	float2 q[4] = {float2(0,0), float2(1,0), float2(0,1), float2(1,1)};
	return q[vid & 3];
}
V placeQuad(float fi, float2 q, float tick, float2 res, float2 quadSize) {
	float a = tick * 0.017 + fi * 0.37;
	float2 base = float2(fmod(fi * 17.0, res.x), fmod(fi * 13.0, res.y));
	base += float2(cos(a), sin(a)) * 120.0;
	float2 c = (q - 0.5) * quadSize;
	float2 p = base + float2(c.x * cos(a) - c.y * sin(a), c.x * sin(a) + c.y * cos(a));
	V out;
	out.uv = q;
	out.pos = float4(p.x / res.x * 2.0 - 1.0, 1.0 - p.y / res.y * 2.0, 0.0, 1.0);
	return out;
}
vertex V v_inst(uint vid [[vertex_id]], uint iid [[instance_id]],
		constant float &tick [[buffer(0)]], constant float2 &res [[buffer(1)]],
		constant float2 &quadSize [[buffer(2)]]) {
	return placeQuad(float(iid), stripCorner(vid), tick, res, quadSize);
}
vertex V v_index(uint vid [[vertex_id]], constant float &index [[buffer(0)]],
		constant float &tick [[buffer(1)]], constant float2 &res [[buffer(2)]],
		constant float2 &quadSize [[buffer(3)]]) {
	return placeQuad(index, stripCorner(vid), tick, res, quadSize);
}
fragment float4 f_quad(V in [[stage_in]], constant float &tick [[buffer(0)]]) {
	return float4(in.uv.x, in.uv.y, fract(tick * 0.01), 1.0);
}
vertex V v_fill(uint vid [[vertex_id]]) {
	float2 q = stripCorner(vid);
	V out;
	out.uv = q;
	out.pos = float4(q * 2.0 - 1.0, 0.0, 1.0);
	return out;
}
fragment float4 f_fill(V in [[stage_in]], constant int &k [[buffer(0)]],
		constant float &tick [[buffer(1)]]) {
	float v = in.uv.x * 0.7071 + in.uv.y * 0.2929 + tick * 0.0001;
	for (int i = 0; i < k; i++) {
		v = v * 0.999 + 0.001;
		v = fract(v * 1.0001 + 0.0001);
	}
	return float4(v, 1.0 - v, fract(v * 3.0), 1.0);
}
"""

typealias Pipelines = (quad: MTLRenderPipelineState, index: MTLRenderPipelineState, fill: MTLRenderPipelineState)

func makePipelines(_ device: MTLDevice) -> Pipelines? {
	guard let library = try? device.makeLibrary(source: mslSource, options: MTLCompileOptions())
	else { return nil }
	func build(_ vertex: String, _ fragment: String) -> MTLRenderPipelineState? {
		let descriptor = MTLRenderPipelineDescriptor()
		descriptor.vertexFunction = library.makeFunction(name: vertex)
		descriptor.fragmentFunction = library.makeFunction(name: fragment)
		descriptor.colorAttachments[0].pixelFormat = .bgra8Unorm
		return try? device.makeRenderPipelineState(descriptor: descriptor)
	}
	guard let quad = build("v_inst", "f_quad"), let index = build("v_index", "f_quad"),
		let fill = build("v_fill", "f_fill")
	else { return nil }
	return (quad, index, fill)
}
