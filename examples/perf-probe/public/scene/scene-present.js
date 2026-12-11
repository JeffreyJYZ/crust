/**
 * Visible pacing and handler-to-present latency for the scene probe. The composite pass renders into
 * the canvas instead of a private target, so the webview has a frame to present, and the loop runs on
 * rAF at display cadence.
 *
 * Latency is handler entry to the next frame's draw plus `gl.finish()`, labelled handler-to-present:
 * it includes the wait for the frame and that frame's work, and excludes the OS event hop, which this
 * scaffold does not measure.
 */
(() => {
	console.log("scene-present: script loaded");
	var S = window.__sceneGl;
	var D = window.__sceneDraw;

	function percentile(values, p) {
		if (values.length === 0) return null;
		var sorted = values.slice().sort(function (a, b) {
			return a - b;
		});
		return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)];
	}

	function canvas() {
		return document.getElementById("gl");
	}

	var pendingAt = -1;
	var latencies = [];
	var intervals = [];
	var lastStart = -1;
	var startedAt = 0;
	var budget = 0;
	var frame = 0;
	var dispatched = 0;
	var wantLatency = 0;

	canvas().addEventListener("pointerdown", function () {
		pendingAt = performance.now();
	});

	function post(row) {
		// Bundled app: hand the row back through the bridge, then ask the backend to quit so the
		// harness sees the process exit. Probe harness: post to its own server instead.
		if (window.crust && window.crust.invoke) {
			console.log("scene-present: handing row to the bridge");
			Promise.resolve(window.crust.ready)
				.then(function () {
					return window.crust.invoke("perf", "report", {
						json: JSON.stringify({ mode: "present", row: row }),
					});
				})
				.then(function () {
					return window.crust.invoke("perf", "quit");
				})
				.catch(function (error) {
					console.error("scene-present: bridge refused " + String(error));
				});
			return;
		}
		fetch("/__result", { method: "POST", body: JSON.stringify({ mode: "present", row: row }) });
	}

	function step(ts) {
		var start = performance.now();
		if (lastStart >= 0) intervals.push(ts - lastStart);
		lastStart = ts;
		// The press happens at the end of this callback, so the next callback start is the next frame.
		if (pendingAt >= 0) {
			latencies.push(start - pendingAt);
			pendingAt = -1;
		}
		D.frame("batched", ++frame, 2000, true);
		S.gl.finish();
		var end = performance.now();
		if (dispatched < wantLatency) {
			dispatched += 1;
			canvas().dispatchEvent(
				new PointerEvent("pointerdown", {
					bubbles: true,
					clientX: 450,
					clientY: 300,
					pointerId: 1,
					pointerType: "mouse",
				}),
			);
		}
		if (end - startedAt < budget) {
			requestAnimationFrame(step);
			return;
		}
		var median = percentile(intervals, 0.5);
		var dropped = 0;
		var budgetMs = 1000 / 60;
		for (var i = 0; i < intervals.length; i += 1) {
			var slots = Math.max(1, Math.round(intervals[i] / budgetMs));
			if (slots > 1) dropped += slots - 1;
		}
		var jank = intervals.filter(function (d) {
			return median !== null && d > 2 * median;
		}).length;
		var elapsed = (end - startedAt) / 1000;
		post({
			seconds: elapsed,
			frames: frame,
			intervalP50: median,
			intervalP95: percentile(intervals, 0.95),
			intervalP99: percentile(intervals, 0.99),
			intervalMax: intervals.length ? Math.max.apply(null, intervals) : null,
			intervals: intervals.length,
			fps: elapsed > 0 ? frame / elapsed : null,
			droppedOver60: dropped,
			jankOver2x: jank,
			latencySamples: latencies.length,
			latencyP50: percentile(latencies, 0.5),
			latencyP95: percentile(latencies, 0.95),
			latencyMax: latencies.length ? Math.max.apply(null, latencies) : null,
			visibility: document.visibilityState,
			viewport: [window.innerWidth, window.innerHeight],
			origin: [window.screenX, window.screenY],
			backing: [S.W, S.H],
			shape: window.__sceneShape || null,
		});
	}

	/** Run for `durationMs` of paced frames, taking up to `samples` handler latencies inside it. */
	function present(durationMs, samples) {
		latencies = [];
		intervals = [];
		lastStart = -1;
		frame = 0;
		dispatched = 0;
		wantLatency = samples;
		pendingAt = -1;
		startedAt = performance.now();
		budget = durationMs;
		requestAnimationFrame(step);
		return JSON.stringify({ ok: true, started: "present" });
	}

	function drawPresentFrame() {
		D.frame("batched", ++frame, 2000, true);
		S.gl.finish();
	}
	window.__scenePresent = {
		present: present,
		autoStart: function () {
			var tries = 0;
			function attempt() {
				tries += 1;
				if (!window.crust || !window.crust.invoke) {
					if (tries < 100) setTimeout(attempt, 50);
					return;
				}
				var info = window.__scene ? window.__scene.info() : "no driver";
				if (info.indexOf(String.fromCharCode(34) + "ready" + String.fromCharCode(34) + ":true") < 0) {
					post({ error: "scene not ready: " + info });
					return;
				}
				Promise.resolve(window.crust.ready)
					.then(function () {
						window.__sceneShapeHelpers.shapeThenRun({
							drawFrame: drawPresentFrame,
							present: present,
							post: post,
							width: 900,
							height: 600,
						});
					})
					.catch(function (error) {
						post({ error: "bridge refused: " + String(error) });
					});
			}
			attempt();
		},
	};
})();
