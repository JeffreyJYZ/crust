/**
 * Driver for the limit probe. `run()` issues frame after frame synchronously, forces each one to
 * complete, and records three phases: encode (JS submit), the `gl.finish` call, and the 1x1 readback
 * that proves the frame is done. There is no rAF and no timer inside the loop, so display cadence
 * cannot cap or inflate a number: each sample is the stack's own cost and `1000 / p50` is the
 * ceiling. `performance.now()` is coarsened to 1 ms here, so the low end is a 1 ms floor; every
 * crossing of the 16.7 ms budget is far above it.
 */
(() => {
	var spec = null;
	var ready = false;
	var bootError = null;
	var gl = window.__limitGl;
	var c2d = window.__limit2d;
	var px = new Uint8Array(4);
	var tick = 0;

	function percentile(values, p) {
		if (values.length === 0) return null;
		var sorted = values.slice().sort((a, b) => a - b);
		var at = Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1);
		return sorted[at];
	}

	function phase(fn) {
		var t0 = performance.now();
		fn();
		return performance.now() - t0;
	}

	function sample(axis, value) {
		tick += 1;
		var enc = 0;
		var fin = 0;
		var read = 0;
		if (axis === "canvas2d") {
			enc = phase(() => {
				c2d.drawRects(value, tick);
			});
			read = phase(() => {
				c2d.complete();
			});
		} else {
			enc = phase(() => {
				gl.clear();
				if (axis === "geometry") gl.drawGeometry(value, tick);
				else if (axis === "fill") gl.drawFill(value, tick);
				else if (axis === "calls") gl.drawCalls(value, tick);
			});
			fin = phase(() => {
				gl.finish();
			});
			read = phase(() => {
				gl.readPixel(px);
			});
		}
		return { enc: enc, fin: fin, read: read, tot: enc + fin + read };
	}

	function summarize(config, samples, elapsedMs) {
		var key = (k) => samples.map((s) => s[k]);
		var cost = percentile(key("tot"), 0.5);
		return {
			id: config.id,
			axis: config.axis,
			value: config.value,
			frames: samples.length,
			elapsedMs: elapsedMs,
			encP50: percentile(key("enc"), 0.5),
			encP95: percentile(key("enc"), 0.95),
			finP50: percentile(key("fin"), 0.5),
			finP95: percentile(key("fin"), 0.95),
			readP50: percentile(key("read"), 0.5),
			readP95: percentile(key("read"), 0.95),
			costP50: cost,
			costP95: percentile(key("tot"), 0.95),
			costMax: samples.length ? Math.max.apply(null, key("tot")) : null,
			fps: cost > 0 ? 1000 / cost : null,
			visibility: document.visibilityState,
			viewport: [window.innerWidth, window.innerHeight],
			dpr: window.devicePixelRatio,
			backing: gl.ok ? gl.info().drawingBuffer : c2d.info().backing,
		};
	}

	function run(config) {
		if (!ready)
			return JSON.stringify({
				ok: false,
				reason: bootError || "spec not loaded",
			});
		var axis = config.axis;
		var value = typeof config.value === "number" ? config.value : 0;
		var durationMs =
			typeof config.durationMs === "number" ? config.durationMs : 1500;
		document.getElementById("gl").style.display =
			axis === "canvas2d" ? "none" : "block";
		document.getElementById("c2d").style.display =
			axis === "canvas2d" ? "block" : "none";
		var startedAt = performance.now();
		var until = startedAt + durationMs;
		var samples = [];
		while (performance.now() < until) samples.push(sample(axis, value));
		return JSON.stringify({
			ok: true,
			row: summarize(config, samples, performance.now() - startedAt),
		});
	}

	function info() {
		return JSON.stringify({
			ready: ready,
			error: bootError,
			dpr: window.devicePixelRatio,
			width: window.innerWidth,
			height: window.innerHeight,
			visibility: document.visibilityState,
			gl: gl.ok ? gl.info() : { ok: false, reason: gl.reason },
			c2d: c2d.ok ? c2d.info() : { ok: false, reason: c2d.reason },
			specVersion: spec ? spec.version : null,
		});
	}

	function start(loaded) {
		spec = loaded;
		if (!gl.ok) {
			bootError = gl.reason;
			return;
		}
		var built = gl.init(spec);
		if (!built.ok) {
			bootError = built.reason;
			return;
		}
		ready = true;
	}

	fetch("spec.json")
		.then((reply) => reply.json())
		.then(start)
		.catch((error) => {
			bootError = String(error);
		});

	window.__limit = { run: run, info: info };
})();
