/**
 * Frame-clock modes for the complex-scene probe: `latency`, `paced` and `parity`. All three need
 * either rAF or a large payload, so they live apart from the synchronous cost loop. Each one posts
 * its row to the harness's server; the bridge does not await a promise.
 */
(() => {
	var S = window.__sceneGl;
	var D = window.__sceneDraw;

	function percentile(values, p) {
		if (values.length === 0) return null;
		var sorted = values.slice().sort(function (a, b) {
			return a - b;
		});
		return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)];
	}

	function post(body) {
		fetch("/__result", { method: "POST", body: JSON.stringify(body) });
	}

	function canvas() {
		return document.getElementById("gl");
	}

	/* Latency: a synthetic pointerdown on the canvas, handler timestamp to the next rAF entry. */
	var pendingAt = -1;
	var samples = [];
	var remaining = 0;
	var done = null;
	var tick = 0;
	var running = false;

	/* The handler half of the measurement: a real listener on the canvas. */
	canvas().addEventListener("pointerdown", function () {
		pendingAt = performance.now();
	});

	function rafLoop() {
		var start = performance.now();
		if (pendingAt >= 0) {
			samples.push(start - pendingAt);
			pendingAt = -1;
		}
		if (remaining > 0) {
			remaining -= 1;
			canvas().dispatchEvent(
				new PointerEvent("pointerdown", {
					bubbles: true,
					clientX: 900,
					clientY: 640,
					pointerId: 1,
					pointerType: "mouse",
				}),
			);
			D.frame("batched", ++tick, 2000);
			S.gl.finish();
		} else if (done !== null) {
			var finish = done;
			done = null;
			running = false;
			finish();
			return;
		}
		requestAnimationFrame(rafLoop);
	}

	function latency(n) {
		samples = [];
		remaining = n;
		done = function () {
			post({
				mode: "latency",
				row: {
					samples: samples.length,
					p50: percentile(samples, 0.5),
					p95: percentile(samples, 0.95),
					max:
						samples.length > 0
							? Math.max.apply(null, samples)
							: null,
					label:
						"pointerdown handler to next rAF callback entry, scene drawn per frame",
					visibility: document.visibilityState,
				},
			});
		};
		if (!running) {
			running = true;
			requestAnimationFrame(rafLoop);
		}
	}

	/* Paced: observed rAF intervals over `frames` frames. Refused by the CLI unless approved. */
	function paced(frames) {
		var deltas = [];
		var last = 0;
		var seen = 0;
		var frame = 0;
		function step(ts) {
			if (last !== 0) deltas.push(ts - last);
			last = ts;
			D.frame("batched", ++frame, 2000);
			S.gl.finish();
			seen += 1;
			if (seen < frames) {
				requestAnimationFrame(step);
				return;
			}
			var median = percentile(deltas, 0.5);
			post({
				mode: "paced",
				row: {
					frames: seen,
					intervalP50: median,
					intervalP95: percentile(deltas, 0.95),
					intervalMax: Math.max.apply(null, deltas),
					droppedOver33: deltas.filter(function (d) {
						return d > 33;
					}).length,
					jankOver2x: deltas.filter(function (d) {
						return median !== null && d > 2 * median;
					}).length,
					visibility: document.visibilityState,
				},
			});
		}
		requestAnimationFrame(step);
	}

	/** Frame-0 readback: RGBA8 from the composite target, flipped to a top-down row order. */
	function readFinal() {
		var bytes = new Uint8Array(S.W * S.H * 4);
		S.bind(S.targets().final);
		S.gl.readPixels(0, 0, S.W, S.H, S.gl.RGBA, S.gl.UNSIGNED_BYTE, bytes);
		var flipped = new Uint8Array(bytes.length);
		var stride = S.W * 4;
		for (var y = 0; y < S.H; y += 1) {
			var src = (S.H - 1 - y) * stride;
			flipped.set(bytes.subarray(src, src + stride), y * stride);
		}
		return flipped;
	}

	/** Frame 0 of `batched`, raw RGBA plus SHA-256 of the same bytes the file holds. */
	function parity() {
		D.frame("batched", 0, 2000);
		S.gl.finish();
		var bytes = readFinal();
		fetch("/__frame0", { method: "POST", body: bytes })
			.then(function () {
				return crypto.subtle.digest("SHA-256", bytes);
			})
			.then(function (digest) {
				var hex = "";
				var view = new Uint8Array(digest);
				for (var i = 0; i < view.length; i += 1)
					hex += (view[i] < 16 ? "0" : "") + view[i].toString(16);
				post({
					mode: "parity",
					row: {
						hash: hex,
						bytes: bytes.length,
						width: S.W,
						height: S.H,
						hdr: S.info().hdr,
					},
				});
			})
			.catch(function (error) {
				post({ mode: "parity-error", row: { reason: String(error) } });
			});
	}

	window.__sceneModes = {
		percentile: percentile,
		latency: latency,
		paced: paced,
		parity: parity,
	};
})();
