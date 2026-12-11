/**
 * GLSL sources for the complex-scene probe. Literal here, mirrored in `spec.json`, so the written
 * scene and the running scene cannot drift. Units are device pixels on the 3600x2560 surface:
 * centre (1800,1280), sprite orbit radii 600/420, sprite quad 48, particle quad 8.
 */
(() => {
	var HEAD = "#version 300 es\n";
	var FULL_VS =
		HEAD +
		"in vec2 aQuad;\nout vec2 vUv;\n" +
		"void main() { vUv = aQuad; gl_Position = vec4(aQuad * 2.0 - 1.0, 0.0, 1.0); }";
	var BG_FS =
		HEAD +
		"precision highp float;\nin vec2 vUv;\nout vec4 outColor;\n" +
		"void main() {\n" +
		"  vec3 top = vec3(0.05, 0.06, 0.10);\n" +
		"  vec3 bot = vec3(0.015, 0.02, 0.03);\n" +
		"  outColor = vec4(mix(bot, top, vUv.y), 1.0);\n" +
		"}";
	// The sprite body is shared: the instanced program derives pos/rot/index from gl_InstanceID and
	// uFrame, the per-draw program receives the same three as uniforms. Colour and alpha are the
	// Metal lane's constants (`52-metal-scene.md`): rgb(fract(i*0.13), fract(i*0.29), 0.55) at 0.55.
	var SPRITE_BODY =
		"  vec2 c = (aQuad - 0.5) * uSize;\n" +
		"  vec2 p = uPos + vec2(c.x * cos(uRot) - c.y * sin(uRot),\n" +
		"                       c.x * sin(uRot) + c.y * cos(uRot));\n" +
		"  vUv = aQuad;\n  vAlpha = 0.55;\n" +
		"  vTint = vec3(fract(uIndex * 0.13), fract(uIndex * 0.29), 0.55);\n" +
		"  gl_Position = vec4(p.x / uRes.x * 2.0 - 1.0, 1.0 - p.y / uRes.y * 2.0, 0.0, 1.0);";
	var SPRITE_INST_VS =
		HEAD +
		"in vec2 aQuad;\nout vec2 vUv;\nout float vAlpha;\nout vec3 vTint;\n" +
		"uniform float uFrame;\nuniform vec2 uRes;\nuniform vec2 uCenter;\n" +
		"uniform float uSize;\n" +
		"uniform float uScale;\n" +
		"void main() {\n" +
		"  float i = float(gl_InstanceID);\n  float f = uFrame;\n" +
		"  vec2 uPos = uCenter + vec2(600.0 * uScale * sin(0.013 * f + i * 0.11),\n" +
		"                             420.0 * uScale * cos(0.009 * f + i * 0.07));\n" +
		"  float uRot = 0.4 * sin(0.02 * f + i);\n" +
		"  float uIndex = i;\n" +
		SPRITE_BODY +
		"\n}";
	var SPRITE_ONE_VS =
		HEAD +
		"in vec2 aQuad;\nout vec2 vUv;\nout float vAlpha;\nout vec3 vTint;\n" +
		"uniform vec2 uRes;\nuniform vec2 uPos;\nuniform float uRot;\n" +
		"uniform float uSize;\nuniform float uIndex;\n" +
		"void main() {\n" +
		SPRITE_BODY +
		"\n}";
	var SPRITE_FS =
		HEAD +
		"precision highp float;\nin vec2 vUv;\nin float vAlpha;\nin vec3 vTint;\n" +
		"out vec4 outColor;\n" +
		"void main() {\n" +
		"  outColor = vec4(vTint, vAlpha);\n" +
		"}";
	var PARTICLE_VS =
		HEAD +
		"in vec2 aQuad;\nout vec2 vUv;\nout float vAlpha;\n" +
		"uniform float uFrame;\nuniform vec2 uRes;\nuniform vec2 uCenter;\n" +
		"uniform float uSize;\nuniform float uScale;\n" +
		"void main() {\n" +
		"  float i = float(gl_InstanceID);\n  float f = uFrame;\n" +
		"  float r = (60.0 + mod(i * 37.0 + f * 3.0, 1400.0)) * uScale;\n" +
		"  float a = i * 0.618;\n" +
		"  vec2 uPos = uCenter + vec2(r * cos(a), r * sin(a));\n" +
		"  vAlpha = 0.3 + 0.2 * sin(0.05 * f + i);\n" +
		"  vec2 p = uPos + (aQuad - 0.5) * uSize;\n" +
		"  vUv = aQuad;\n" +
		"  gl_Position = vec4(p.x / uRes.x * 2.0 - 1.0, 1.0 - p.y / uRes.y * 2.0, 0.0, 1.0);\n" +
		"}";
	var PARTICLE_FS =
		HEAD +
		"precision highp float;\nin vec2 vUv;\nin float vAlpha;\nout vec4 outColor;\n" +
		"void main() {\n" +
		"  outColor = vec4(1.0, 0.75, 0.42, vAlpha);\n" +
		"}";
	var BRIGHT_FS =
		HEAD +
		"precision highp float;\nin vec2 vUv;\nout vec4 outColor;\n" +
		"uniform sampler2D uScene;\n" +
		"void main() {\n" +
		"  vec3 rgb = texture(uScene, vUv).rgb;\n" +
		"  float luma = dot(rgb, vec3(0.2126, 0.7152, 0.0722));\n" +
		"  outColor = vec4(rgb * clamp((luma - 0.7) * 2.0, 0.0, 1.0), 1.0);\n" +
		"}";
	// 9-tap separable gaussian, the Metal lane's weights, offsets -4..4, normalised to 1.
	var BLUR_FS =
		HEAD +
		"precision highp float;\nin vec2 vUv;\nout vec4 outColor;\n" +
		"uniform sampler2D uSrc;\nuniform vec2 uDir;\n" +
		"void main() {\n" +
		"  vec3 s = texture(uSrc, vUv).rgb * 0.227027;\n" +
		"  s += (texture(uSrc, vUv + uDir).rgb + texture(uSrc, vUv - uDir).rgb) * 0.194595;\n" +
		"  s += (texture(uSrc, vUv + uDir * 2.0).rgb + texture(uSrc, vUv - uDir * 2.0).rgb) * 0.121622;\n" +
		"  s += (texture(uSrc, vUv + uDir * 3.0).rgb + texture(uSrc, vUv - uDir * 3.0).rgb) * 0.054054;\n" +
		"  s += (texture(uSrc, vUv + uDir * 4.0).rgb + texture(uSrc, vUv - uDir * 4.0).rgb) * 0.016216;\n" +
		"  outColor = vec4(s, 1.0);\n" +
		"}";
	var COMPOSITE_FS =
		HEAD +
		"precision highp float;\nin vec2 vUv;\nout vec4 outColor;\n" +
		"uniform sampler2D uScene;\nuniform sampler2D uBloom;\n" +
		"void main() {\n" +
		"  outColor = vec4(clamp(texture(uScene, vUv).rgb + texture(uBloom, vUv).rgb,\n" +
		"                        0.0, 1.0), 1.0);\n" +
		"}";
	window.__sceneGlsl = {
		FULL_VS: FULL_VS,
		BG_FS: BG_FS,
		SPRITE_INST_VS: SPRITE_INST_VS,
		SPRITE_ONE_VS: SPRITE_ONE_VS,
		SPRITE_FS: SPRITE_FS,
		PARTICLE_VS: PARTICLE_VS,
		PARTICLE_FS: PARTICLE_FS,
		BRIGHT_FS: BRIGHT_FS,
		BLUR_FS: BLUR_FS,
		COMPOSITE_FS: COMPOSITE_FS,
	};
})();
