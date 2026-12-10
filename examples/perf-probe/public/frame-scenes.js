/**
 * The four frame-attribution surfaces. This file owns the DOM, the WebGL program and one `draw`
 * call per scene; the driver in `frame.js` owns the rAF loop and the counters, so each file has one
 * responsibility and stays under the line cap.
 */
(() => {
	var W = 880;
	var H = 360;
	var N = 200;
	var stage = document.getElementById("stage");
	var c2dCanvas = document.getElementById("c2d");
	var glCanvas = document.getElementById("gl");
	var paint = c2dCanvas.getContext("2d");
	var gl = glCanvas.getContext("webgl2") || glCanvas.getContext("webgl");
	var glState = gl ? initGl(gl) : { ok: false, reason: "no WebGL context" };
	var rows = document.getElementById("rows");
	var rowCells = [];
	for (let r = 0; r < 60; r += 1) {
		const cell = document.createElement("span");
		cell.textContent = String(r);
		rows.appendChild(cell);
		rowCells.push(cell);
	}
	var cells = [];
	var baseX = [];
	var baseY = [];
	for (let i = 0; i < N; i += 1) {
		const cell = document.createElement("span");
		stage.appendChild(cell);
		cells.push(cell);
		baseX.push((i * 17) % W);
		baseY.push((i * 13) % H);
	}

	function initGl(context) {
		var vs =
			"precision mediump float; attribute vec2 aQuad; attribute vec2 aOffset;" +
			"uniform float uTick; uniform vec2 uRes;" +
			"void main(){ float t = mod(uTick, 1000.0);" +
			" vec2 p = mod(aOffset + vec2(t * 0.37, 0.0), uRes) + aQuad * vec2(12.0, 8.0);" +
			" gl_Position = vec4(p.x / uRes.x * 2.0 - 1.0, 1.0 - p.y / uRes.y * 2.0, 0.0, 1.0); }";
		var fs =
			"precision mediump float; uniform float uTick;" +
			"void main(){ float g = mod(floor(uTick) + gl_FragCoord.x + gl_FragCoord.y, 2.0);" +
			" gl_FragColor = vec4(g, 0.35, 1.0 - g, 1.0); }";
		var program = context.createProgram();
		for (let s = 0; s < 2; s += 1) {
			const shader = context.createShader(
				s === 0 ? context.VERTEX_SHADER : context.FRAGMENT_SHADER,
			);
			context.shaderSource(shader, s === 0 ? vs : fs);
			context.compileShader(shader);
			if (!context.getShaderParameter(shader, context.COMPILE_STATUS))
				return {
					ok: false,
					reason: `shader `,
				};
			context.attachShader(program, shader);
		}
		context.linkProgram(program);
		if (!context.getProgramParameter(program, context.LINK_STATUS))
			return {
				ok: false,
				reason: `link `,
			};
		context.useProgram(program);
		var quad = context.createBuffer();
		context.bindBuffer(context.ARRAY_BUFFER, quad);
		context.bufferData(
			context.ARRAY_BUFFER,
			new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
			context.STATIC_DRAW,
		);
		var aQuad = context.getAttribLocation(program, "aQuad");
		context.enableVertexAttribArray(aQuad);
		context.vertexAttribPointer(aQuad, 2, context.FLOAT, false, 0, 0);
		var offsets = new Float32Array(N * 2);
		for (let j = 0; j < N; j += 1) {
			offsets[j * 2] = (j * 17) % W;
			offsets[j * 2 + 1] = (j * 13) % H;
		}
		var offsetBuf = context.createBuffer();
		context.bindBuffer(context.ARRAY_BUFFER, offsetBuf);
		context.bufferData(context.ARRAY_BUFFER, offsets, context.STATIC_DRAW);
		var aOffset = context.getAttribLocation(program, "aOffset");
		context.enableVertexAttribArray(aOffset);
		context.vertexAttribPointer(aOffset, 2, context.FLOAT, false, 0, 0);
		var inst = context.getExtension("ANGLE_instanced_arrays");
		if (context.drawArraysInstanced === undefined && inst) {
			inst.vertexAttribDivisorANGLE(aOffset, 1);
		} else {
			context.vertexAttribDivisor(aOffset, 1);
		}
		return {
			ok: true,
			context: context,
			inst: inst,
			uTick: context.getUniformLocation(program, "uTick"),
			uRes: context.getUniformLocation(program, "uRes"),
		};
	}

	function show(which) {
		stage.style.display = which === "transform" ? "block" : "none";
		rows.style.display = which === "baseline" ? "grid" : "none";
		const surface =
			which === "webgl" ? "gl" : which === "transform" ? "" : "c2d";
		c2dCanvas.style.display = surface === "c2d" ? "block" : "none";
		glCanvas.style.display = surface === "gl" ? "block" : "none";
	}

	function paintRects(tick) {
		paint.clearRect(0, 0, c2dCanvas.width, c2dCanvas.height);
		for (let j = 0; j < N; j += 1) {
			paint.fillStyle = (j + tick) % 2 === 0 ? "#3a6ea5" : "#a53a6e";
			paint.fillRect(
				(j * 17 + tick) % c2dCanvas.width,
				(j * 13) % c2dCanvas.height,
				12,
				8,
			);
		}
	}

	function draw(which, now) {
		var tick = Math.floor(now / 16) % 1000;
		if (which === "transform") {
			for (let i = 0; i < N; i += 1) {
				const x = (baseX[i] + tick * 0.37) % W;
				cells[i].style.transform =
					`translate3d(${x}px,${baseY[i]}px,0)`;
				cells[i].style.opacity = 0.4 + (0.6 * ((i + tick) % 10)) / 10;
			}
			return;
		}
		// The 01-baseline workload verbatim: 60 DOM rows updated, then 200 canvas rects.
		if (which === "baseline") {
			for (let r = 0; r < rowCells.length; r += 1)
				rowCells[r].textContent = `${r}:${tick}`;
			paintRects(tick);
			return;
		}
		if (which === "canvas2d") {
			paintRects(tick);
			return;
		}
		if (which === "webgl" && glState.ok) {
			const context = glState.context;
			context.viewport(0, 0, glCanvas.width, glCanvas.height);
			context.clearColor(0.106, 0.125, 0.157, 1);
			context.clear(context.COLOR_BUFFER_BIT);
			context.uniform1f(glState.uTick, tick);
			context.uniform2f(glState.uRes, glCanvas.width, glCanvas.height);
			if (context.drawArraysInstanced) {
				context.drawArraysInstanced(context.TRIANGLE_STRIP, 0, 4, N);
			} else {
				glState.inst.drawArraysInstancedANGLE(
					context.TRIANGLE_STRIP,
					0,
					4,
					N,
				);
			}
		}
	}

	window.__frameScenes = {
		show: show,
		draw: draw,
		webgl: glState.ok,
		webglReason: glState.ok ? null : glState.reason,
	};
})();
