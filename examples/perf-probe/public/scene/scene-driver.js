/**
 * Cost driver for the complex-scene probe. Each frame's work is issued, forced to complete
 * (`gl.finish` then a 1x1 readback of the composite target), and timed in three phases, so JS
 * encode, the fence and the readback are named rather than assumed. No rAF inside a cost sample, so
 * display cadence cannot cap or inflate it; the frame-clock modes live in `scene-modes.js`.
 *
 * A 600-frame run must not sit inside one `evaluateJavaScript` call, so it yields between chunks and
 * posts its row to the harness's server, which wakes the waiter directly.
 */
(() => {
	console.log("scene-driver: script loaded");
	var S = window.__sceneGl;
	var D = window.__sceneDraw;
	var M = window.__sceneModes;
	var ready = false;
	var bootError = null;
	var px = new Uint8Array(4);
	var frameCounter = 0;

	function phase(fn) {
		var t0 = performance.now();
		fn();
		return performance.now() - t0;
	}

	function sample(kind, count) {
		frameCounter += 1;
		var enc = phase(function () {
			D.frame(kind, frameCounter, count);
		});
		var fin = phase(function () {
			S.gl.finish();
		});
		var read = phase(function () {
			S.gl.readPixels(0, 0, 1, 1, S.gl.RGBA, S.gl.UNSIGNED_BYTE, px);
		});
		return { enc: enc, fin: fin, read: read, tot: enc + fin + read };
	}

	function summarize(cfg, samples) {
		var tot = samples.map(function (s) {
			return s.tot;
		});
		var p50 = M.percentile(tot, 0.5);
		return {
			kind: cfg.kind,
			count: cfg.count,
			frames: samples.length,
			encP50: M.percentile(samples.map(function (s) { return s.enc; }), 0.5),
			encP95: M.percentile(samples.map(function (s) { return s.enc; }), 0.95),
			finP50: M.percentile(samples.map(function (s) { return s.fin; }), 0.5),
			readP50: M.percentile(samples.map(function (s) { return s.read; }), 0.5),
			costP50: p50,
			costP95: M.percentile(tot, 0.95),
			costP99: M.percentile(tot, 0.99),
			costMax: Math.max.apply(null, tot),
			over16: tot.filter(function (v) {
				return v > 16.7;
			}).length,
			over33: tot.filter(function (v) {
				return v > 33;
			}).length,
			fps: p50 !== null && p50 > 0 ? 1000 / p50 : null,
			budgetMs: 16.7,
			visibility: document.visibilityState,
			hdr: S.info().hdr,
			backing: [S.W, S.H],
		};
	}

	/** Warm once, then take exactly `frames` samples, yielding between chunks. */
	function cost(cfg) {
		var frames = cfg.frames || 600;
		var warm = cfg.warm === undefined ? 20 : cfg.warm;
		var samples = [];
		var taken = 0;
		for (var w = 0; w < warm; w += 1) sample(cfg.kind, cfg.count);
		function step() {
			var n = Math.min(50, frames - taken);
			for (var i = 0; i < n; i += 1) samples.push(sample(cfg.kind, cfg.count));
			taken += n;
			if (taken < frames) setTimeout(step, 0);
			else post({ mode: "cost", row: summarize(cfg, samples) });
		}
		step();
	}

	function post(body) {
		fetch("/__result", { method: "POST", body: JSON.stringify(body) });
	}

	function info() {
		return JSON.stringify({
			ready: ready,
			error: bootError,
			visibility: document.visibilityState,
			dpr: window.devicePixelRatio,
			viewport: [window.innerWidth, window.innerHeight],
			gl: S.ok ? S.info() : { ok: false, reason: S.reason },
		});
	}

	function start(glsl) {
		if (!S.ok) {
			bootError = S.reason;
			return;
		}
		try {
			var built = S.build(glsl);
			if (!built.ok) {
				bootError = built.reason;
				return;
			}
			ready = true;
		} catch (error) {
			bootError = String(error);
		}
		// The visible run reports its own failure too, so a broken scene is a row, not silence.
		if (window.__scenePresent) window.__scenePresent.autoStart();
	}

	function gate(name, run) {
		return function (arg) {
			if (!ready) return JSON.stringify({ ok: false, reason: bootError });
			run(arg);
			return JSON.stringify({ ok: true, started: name });
		};
	}

	window.__scene = {
		info: info,
		cost: gate("cost", cost),
		latency: gate("latency", function (n) {
			M.latency(n || 200);
		}),
		paced: gate("paced", function (frames) {
			M.paced(frames || 300);
		}),
		parity: gate("parity", function () {
			M.parity();
		}),
	};

	start(window.__sceneGlsl);
})();
