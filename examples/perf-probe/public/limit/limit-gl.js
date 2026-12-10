/**
 * WebGL2 surfaces for the limit probe. One program per axis, built from the shader source in
 * `spec.json` so the page and the written specification cannot drift. Each `draw*` call issues one
 * frame's work and returns nothing: the driver owns the clear, the clock and the forced completion.
 */
(() => {
	var canvas = document.getElementById("gl");
	var gl = canvas.getContext("webgl2", {
		alpha: false,
		antialias: false,
		depth: false,
		stencil: false,
		premultipliedAlpha: false,
		preserveDrawingBuffer: false,
	});
	if (!gl) {
		window.__limitGl = { ok: false, reason: "no webgl2 context" };
		return;
	}
	var quad = gl.createBuffer();
	gl.bindBuffer(gl.ARRAY_BUFFER, quad);
	gl.bufferData(
		gl.ARRAY_BUFFER,
		new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
		gl.STATIC_DRAW,
	);
	var aQuad = -1;
	var programs = {};

	function build(name, vertexLines, fragmentLines) {
		var vs = compile(gl.VERTEX_SHADER, vertexLines.join("\n"));
		if (!vs.ok) return { ok: false, reason: name + " vs: " + vs.reason };
		var fs = compile(gl.FRAGMENT_SHADER, fragmentLines.join("\n"));
		if (!fs.ok) return { ok: false, reason: name + " fs: " + fs.reason };
		var program = gl.createProgram();
		gl.attachShader(program, vs.shader);
		gl.attachShader(program, fs.shader);
		gl.linkProgram(program);
		if (!gl.getProgramParameter(program, gl.LINK_STATUS))
			return {
				ok: false,
				reason: name + " link: " + gl.getProgramInfoLog(program),
			};
		return {
			ok: true,
			program: program,
			uTick: gl.getUniformLocation(program, "uTick"),
			uK: gl.getUniformLocation(program, "uK"),
			uIndex: gl.getUniformLocation(program, "uIndex"),
			uRes: gl.getUniformLocation(program, "uRes"),
			uQuadSize: gl.getUniformLocation(program, "uQuadSize"),
		};
	}

	function compile(type, source) {
		var shader = gl.createShader(type);
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
			return { ok: false, reason: gl.getShaderInfoLog(shader) };
		return { ok: true, shader: shader };
	}

	function bindQuad() {
		aQuad = gl.getAttribLocation(
			gl.getParameter(gl.CURRENT_PROGRAM),
			"aQuad",
		);
		gl.bindBuffer(gl.ARRAY_BUFFER, quad);
		gl.enableVertexAttribArray(aQuad);
		gl.vertexAttribPointer(aQuad, 2, gl.FLOAT, false, 0, 0);
	}

	function init(spec) {
		var axes = spec.axes;
		var g = build(
			"geometry",
			axes.geometry.vertexShaderLines,
			axes.geometry.fragmentShaderLines,
		);
		if (!g.ok) return g;
		programs.geometry = g;
		var f = build(
			"fill",
			axes.fill.vertexShaderLines,
			axes.fill.fragmentShaderLines,
		);
		if (!f.ok) return f;
		programs.fill = f;
		var d = build(
			"drawCalls",
			axes.drawCalls.vertexShaderLines,
			axes.drawCalls.fragmentShaderLines,
		);
		if (!d.ok) return d;
		programs.drawCalls = d;
		gl.disable(gl.DEPTH_TEST);
		gl.disable(gl.BLEND);
		gl.disable(gl.SCISSOR_TEST);
		gl.viewport(0, 0, canvas.width, canvas.height);
		return {
			ok: true,
			width: canvas.width,
			height: canvas.height,
			renderer: gl.getParameter(gl.RENDERER),
		};
	}

	function use(name) {
		var p = programs[name];
		gl.useProgram(p.program);
		bindQuad();
		gl.uniform2f(p.uRes, canvas.width, canvas.height);
		gl.uniform2f(p.uQuadSize, quadSize.width, quadSize.height);
		return p;
	}

	var quadSize = { width: 24, height: 16 };

	function clear() {
		gl.clearColor(0.106, 0.125, 0.157, 1);
		gl.clear(gl.COLOR_BUFFER_BIT);
	}

	function drawGeometry(n, tick) {
		var p = use("geometry");
		gl.uniform1f(p.uTick, tick);
		gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
	}

	function drawFill(k, tick) {
		var p = use("fill");
		gl.uniform1f(p.uTick, tick);
		gl.uniform1i(p.uK, k);
		gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
	}

	function drawCalls(d, tick) {
		var p = use("drawCalls");
		gl.uniform1f(p.uTick, tick);
		var index = p.uIndex;
		for (let i = 0; i < d; i += 1) {
			gl.uniform1f(index, i);
			gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
		}
	}

	function setQuad(width, height) {
		quadSize = { width: width, height: height };
	}

	window.__limitGl = {
		ok: true,
		init: init,
		setQuad: setQuad,
		clear: clear,
		drawGeometry: drawGeometry,
		drawFill: drawFill,
		drawCalls: drawCalls,
		finish: () => {
			gl.finish();
		},
		readPixel: (px) => {
			gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
		},
		info: () => ({
			renderer: gl.getParameter(gl.RENDERER),
			vendor: gl.getParameter(gl.VENDOR),
			version: gl.getParameter(gl.VERSION),
			drawingBuffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
		}),
	};
})();
