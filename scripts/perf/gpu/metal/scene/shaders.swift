// MSL for the shared complex scene: background gradient, instanced sprites, instanced particles,
// bright pass, separable 9-tap gaussian and an additive composite. Every position comes from the
// CPU-side instance buffer, so the batched and unbatched variants draw the same numbers.
import Metal

let sceneMSL = """
#include <metal_stdlib>
using namespace metal;

struct VOut { float4 pos [[position]]; float2 uv; };
struct CVOut { float4 pos [[position]]; float4 color; };
// One instance layout for sprites and particles: rgba colour first, then pos, size, rotation, pad.
// Colour as a float4 keeps rgb and alpha adjacent, so no writer can put alpha into a padding slot.
struct Inst { float4 color; float2 pos; float2 size; float rot; float2 pad; };
struct U { float2 res; float pad; };

static inline float2 corner(uint vid) {
	float2 q[4] = { float2(0,0), float2(1,0), float2(0,1), float2(1,1) };
	return q[vid & 3u];
}
static inline float4 clip(float2 px, float2 res) {
	return float4(px.x / res.x * 2.0 - 1.0, 1.0 - px.y / res.y * 2.0, 0.0, 1.0);
}

vertex VOut v_bg(uint vid [[vertex_id]], constant U &u [[buffer(0)]]) {
	float2 c = corner(vid);
	VOut o;
	o.pos = clip(c * u.res, u.res);
	o.uv = c;
	return o;
}
fragment float4 f_bg(VOut in [[stage_in]]) {
	float3 top = float3(0.05, 0.06, 0.10);
	float3 bottom = float3(0.015, 0.02, 0.03);
	return float4(mix(top, bottom, in.uv.y), 1.0);
}

vertex CVOut v_sprite(uint vid [[vertex_id]], uint iid [[instance_id]],
		constant Inst *inst [[buffer(0)]], constant U &u [[buffer(1)]]) {
	Inst s = inst[iid];
	float2 c = (corner(vid) - 0.5) * s.size;
	float sn = sin(s.rot), cs = cos(s.rot);
	float2 p = s.pos + float2(c.x * cs - c.y * sn, c.x * sn + c.y * cs);
	CVOut o;
	o.pos = clip(p, u.res);
	o.color = s.color;
	return o;
}
vertex CVOut v_sprite_one(uint vid [[vertex_id]],
		constant Inst &s [[buffer(0)]], constant U &u [[buffer(1)]]) {
	float2 c = (corner(vid) - 0.5) * s.size;
	float sn = sin(s.rot), cs = cos(s.rot);
	float2 p = s.pos + float2(c.x * cs - c.y * sn, c.x * sn + c.y * cs);
	CVOut o;
	o.pos = clip(p, u.res);
	o.color = s.color;
	return o;
}
fragment float4 f_color(CVOut in [[stage_in]]) {
	return in.color;
}

vertex CVOut v_particle(uint vid [[vertex_id]], uint iid [[instance_id]],
		constant Inst *inst [[buffer(0)]], constant U &u [[buffer(1)]]) {
	Inst s = inst[iid];
	float2 p = s.pos + (corner(vid) - 0.5) * s.size;
	CVOut o;
	o.pos = clip(p, u.res);
	o.color = s.color;
	return o;
}

vertex VOut v_fs(uint vid [[vertex_id]]) {
	float2 c = corner(vid);
	VOut o;
	o.pos = float4(c.x * 2.0 - 1.0, 1.0 - c.y * 2.0, 0.0, 1.0);
	o.uv = c;
	return o;
}
fragment float4 f_bright(VOut in [[stage_in]], texture2d<float> src [[texture(0)]],
		sampler smp [[sampler(0)]]) {
	float4 c = src.sample(smp, in.uv);
	float l = dot(c.rgb, float3(0.2126, 0.7152, 0.0722));
	float k = saturate((l - 0.7) * 2.0);
	return float4(c.rgb * k, 1.0);
}

constant float gw[5] = {0.227027, 0.194595, 0.121622, 0.054054, 0.016216};
fragment float4 f_blur_h(VOut in [[stage_in]], texture2d<float> src [[texture(0)]],
		sampler smp [[sampler(0)]], constant float2 &texel [[buffer(0)]]) {
	float3 sum = src.sample(smp, in.uv).rgb * gw[0];
	for (int i = 1; i < 5; i++) {
		sum += src.sample(smp, in.uv + float2(texel.x * float(i), 0.0)).rgb * gw[i];
		sum += src.sample(smp, in.uv - float2(texel.x * float(i), 0.0)).rgb * gw[i];
	}
	return float4(sum, 1.0);
}
fragment float4 f_blur_v(VOut in [[stage_in]], texture2d<float> src [[texture(0)]],
		sampler smp [[sampler(0)]], constant float2 &texel [[buffer(0)]]) {
	float3 sum = src.sample(smp, in.uv).rgb * gw[0];
	for (int i = 1; i < 5; i++) {
		sum += src.sample(smp, in.uv + float2(0.0, texel.y * float(i))).rgb * gw[i];
		sum += src.sample(smp, in.uv - float2(0.0, texel.y * float(i))).rgb * gw[i];
	}
	return float4(sum, 1.0);
}
fragment float4 f_composite(VOut in [[stage_in]], texture2d<float> scene [[texture(0)]],
		texture2d<float> bloom [[texture(1)]], sampler smp [[sampler(0)]]) {
	float3 base = scene.sample(smp, in.uv).rgb;
	float3 lit = bloom.sample(smp, in.uv).rgb;
	return float4(saturate(base + lit), 1.0);
}
"""

struct ScenePipelines {
	let bg: MTLRenderPipelineState
	let sprite: MTLRenderPipelineState
	let spriteOne: MTLRenderPipelineState
	let particle: MTLRenderPipelineState
	let bright: MTLRenderPipelineState
	let blurH: MTLRenderPipelineState
	let blurV: MTLRenderPipelineState
	let composite: MTLRenderPipelineState
}

func makeScenePipelines(
	_ device: MTLDevice, sceneFormat: MTLPixelFormat, bloomFormat: MTLPixelFormat
) -> ScenePipelines? {
	guard let library = try? device.makeLibrary(source: sceneMSL, options: MTLCompileOptions())
	else { return nil }
	func build(_ vertex: String, _ fragment: String, _ format: MTLPixelFormat,
		blend: (MTLBlendFactor, MTLBlendFactor)? = nil) -> MTLRenderPipelineState? {
		let d = MTLRenderPipelineDescriptor()
		d.vertexFunction = library.makeFunction(name: vertex)
		d.fragmentFunction = library.makeFunction(name: fragment)
		d.colorAttachments[0].pixelFormat = format
		if let (s, dst) = blend {
			d.colorAttachments[0].isBlendingEnabled = true
			d.colorAttachments[0].rgbBlendOperation = .add
			d.colorAttachments[0].alphaBlendOperation = .add
			d.colorAttachments[0].sourceRGBBlendFactor = s
			d.colorAttachments[0].sourceAlphaBlendFactor = s
			d.colorAttachments[0].destinationRGBBlendFactor = dst
			d.colorAttachments[0].destinationAlphaBlendFactor = dst
		}
		return try? device.makeRenderPipelineState(descriptor: d)
	}
	guard
		let bg = build("v_bg", "f_bg", sceneFormat),
		let sprite = build("v_sprite", "f_color", sceneFormat, blend: (.sourceAlpha, .oneMinusSourceAlpha)),
		let spriteOne = build(
			"v_sprite_one", "f_color", sceneFormat, blend: (.sourceAlpha, .oneMinusSourceAlpha)),
		let particle = build("v_particle", "f_color", sceneFormat, blend: (.sourceAlpha, .one)),
		let bright = build("v_fs", "f_bright", bloomFormat),
		let blurH = build("v_fs", "f_blur_h", bloomFormat),
		let blurV = build("v_fs", "f_blur_v", bloomFormat),
		let composite = build("v_fs", "f_composite", sceneFormat)
	else { return nil }
	return ScenePipelines(
		bg: bg, sprite: sprite, spriteOne: spriteOne, particle: particle, bright: bright,
		blurH: blurH, blurV: blurV, composite: composite)
}
