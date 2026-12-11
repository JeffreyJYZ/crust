/**
 * WebGL2 scaffolding for the complex-scene probe: context, unit quad, programs, render targets.
 * Scene and bloom targets are RGBA16F when `EXT_color_buffer_float` allows it, RGBA8 otherwise, and
 * the fallback is reported. The composite target is always RGBA8, because that is what frame 0 is
 * read back and hashed from. Everything renders into private textures; the canvas is never drawn,
 * so no drawable wait or display link enters a sample.
 */
(() => {
	// Surface is a parameter, the scene constants are not: `?w=&h=` picks the render size in
	// pixels (the honest screen sizes below the 3600x2560 reference), while centre, orbit radii,
	// quad sizes and every animation formula stay exactly as the shared spec fixes them.
	var params = new URLSearchParams(location.search);
	var W = Number(params.get("w")) || 3600;
	var H = Number(params.get("h")) || 2560;
	var BW = Math.floor(W / 2);
	var BH = Math.floor(H / 2);
	// Radii scale with the short side, so the scene keeps its proportions instead of falling off a
	// smaller surface. The reference surface (3600x2560) has min side 2560, so this is exactly 1
	// there and the reference image is unchanged.
	var SCALE = Math.min(W, H) / 2560;
	var canvas = document.getElementById("gl");
	canvas.width = W;
	canvas.height = H;
	var gl = canvas.getContext("webgl2", {
		alpha: false,
		antialias: false,
		depth: false,
		stencil: false,
		premultipliedAlpha: false,
		preserveDrawingBuffer: false,
	});
	if (!gl) {
		window.__sceneGl = { ok: false, reason: "no webgl2 context" };
		return;
	}
	var floatOk = gl.getExtension("EXT_color_buffer_float") !== null;
	var hdrFormat = floatOk ? gl.RGBA16F : gl.RGBA8;
	var hdrType = floatOk ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;

	var quad = gl.createBuffer();
	gl.bindBuffer(gl.ARRAY_BUFFER, quad);
	gl.bufferData(
		gl.ARRAY_BUFFER,
		new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
		gl.STATIC_DRAW,
	);

	function compile(type, source) {
		var shader = gl.createShader(type);
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
			throw new Error("shader: " + gl.getShaderInfoLog(shader));
		return shader;
	}

	function program(name, vs, fs) {
		var p = gl.createProgram();
		gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
		gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
		gl.linkProgram(p);
		if (!gl.getProgramParameter(p, gl.LINK_STATUS))
			throw new Error(name + " link: " + gl.getProgramInfoLog(p));
		var uniforms = {};
		var count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
		for (var i = 0; i < count; i += 1) {
			var info = gl.getActiveUniform(p, i);
			uniforms[info.name] = gl.getUniformLocation(p, info.name);
		}
		return { name: name, program: p, u: uniforms };
	}

	function build(glsl) {
		programs = {
			background: program("background", glsl.FULL_VS, glsl.BG_FS),
			spriteInst: program("spriteInst", glsl.SPRITE_INST_VS, glsl.SPRITE_FS),
			spriteOne: program("spriteOne", glsl.SPRITE_ONE_VS, glsl.SPRITE_FS),
			particle: program("particle", glsl.PARTICLE_VS, glsl.PARTICLE_FS),
			bright: program("bright", glsl.FULL_VS, glsl.BRIGHT_FS),
			blur: program("blur", glsl.FULL_VS, glsl.BLUR_FS),
			composite: program("composite", glsl.FULL_VS, glsl.COMPOSITE_FS),
		};
		targets = {
			// The scene target is RGBA8 like Metal's `bgra8Unorm`, so the bright pass reads the same
			// 8-bit values; only the bloom chain is half-float.
			scene: target("scene", W, H, gl.RGBA8, gl.UNSIGNED_BYTE),
			bright: target("bright", BW, BH, hdrFormat, hdrType),
			blurA: target("blurA", BW, BH, hdrFormat, hdrType),
			blurB: target("blurB", BW, BH, hdrFormat, hdrType),
			final: target("final", W, H, gl.RGBA8, gl.UNSIGNED_BYTE),
		};
		gl.disable(gl.DEPTH_TEST);
		gl.disable(gl.SCISSOR_TEST);
		gl.disable(gl.CULL_FACE);
		return {
			ok: true,
			floatOk: floatOk,
			hdr: floatOk ? "RGBA16F" : "RGBA8",
		};
	}

	var programs = {};
	var targets = {};

	function target(name, width, height, format, type) {
		var texture = gl.createTexture();
		gl.bindTexture(gl.TEXTURE_2D, texture);
		gl.texImage2D(
			gl.TEXTURE_2D,
			0,
			format,
			width,
			height,
			0,
			gl.RGBA,
			type,
			null,
		);
		// Linear filtering, as Metal's sampler: the bright pass minifies the scene two-to-one and the
		// composite magnifies the blurred target two-to-one, so nearest would pick one texel where
		// the other stack averages four.
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		var fb = gl.createFramebuffer();
		gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
		gl.framebufferTexture2D(
			gl.FRAMEBUFFER,
			gl.COLOR_ATTACHMENT0,
			gl.TEXTURE_2D,
			texture,
			0,
		);
		var status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
		if (status !== gl.FRAMEBUFFER_COMPLETE)
			throw new Error(
				name + " framebuffer incomplete: 0x" + status.toString(16),
			);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		return { name: name, fb: fb, tex: texture, width: width, height: height };
	}

	function use(p) {
		gl.useProgram(p.program);
		var aQuad = gl.getAttribLocation(p.program, "aQuad");
		gl.bindBuffer(gl.ARRAY_BUFFER, quad);
		gl.enableVertexAttribArray(aQuad);
		gl.vertexAttribPointer(aQuad, 2, gl.FLOAT, false, 0, 0);
		return p;
	}

	function bind(t) {
		gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
		gl.viewport(0, 0, t.width, t.height);
	}

	function bindTexture(unit, t, location) {
		gl.activeTexture(gl.TEXTURE0 + unit);
		gl.bindTexture(gl.TEXTURE_2D, t.tex);
		gl.uniform1i(location, unit);
	}

	function drawFull() {
		gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
	}

	window.__sceneGl = {
		ok: true,
		gl: gl,
		W: W,
		H: H,
		BW: BW,
		BH: BH,
		SCALE: SCALE,		build: build,
		programs: function () {
			return programs;
		},
		targets: function () {
			return targets;
		},
		use: use,
		bind: bind,
		bindTexture: bindTexture,
		drawFull: drawFull,
		info: function () {
			return {
				renderer: gl.getParameter(gl.RENDERER),
				vendor: gl.getParameter(gl.VENDOR),
				version: gl.getParameter(gl.VERSION),
				drawingBuffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
				floatOk: floatOk,
				hdr: floatOk ? "RGBA16F" : "RGBA8",
			};
		},
	};
})();
