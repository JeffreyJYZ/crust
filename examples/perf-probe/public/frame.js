/**
 * Frame-attribution driver. The sampler drives one scene at a time: `start(name, ms)` resets the
 * counters and returns immediately; the single rAF loop draws through `__frameScenes` until the
 * deadline, then freezes a row in `last()`. Frame intervals are measured here, CPU is measured by
 * the sampler from libproc. `static` draws nothing so its interval is the display/webview ceiling.
 */
(() => {
	var scenes = window.__frameScenes;
	var deltas = [];
	var longTasks = [];
	var scene = null;
	var startedAt = 0;
	var until = 0;
	var last = 0;
	var active = false;
	var row = "";
	var longTaskSupported = false;
	try {
		new PerformanceObserver((list) => {
			list.getEntries().forEach((entry) => {
				longTasks.push(entry.duration);
			});
		}).observe({ entryTypes: ["longtask"] });
		longTaskSupported = true;
	} catch (_) {
		longTaskSupported = false;
	}

	function percentile(values, p) {
		if (values.length === 0) return null;
		var sorted = values.slice().sort((a, b) => a - b);
		return sorted[
			Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)
		];
	}

	function finish(now) {
		active = false;
		var durationMs = now - startedAt;
		var slow = 0;
		for (let i = 0; i < longTasks.length; i += 1)
			if (longTasks[i] > 50) slow += 1;
		row = JSON.stringify({
			scene: scene,
			durationMs: durationMs,
			frames: deltas.length,
			fps: durationMs > 0 ? deltas.length / (durationMs / 1000) : 0,
			frameP50Ms: percentile(deltas, 0.5),
			frameP95Ms: percentile(deltas, 0.95),
			longTasks: slow,
			longTaskSupported: longTaskSupported,
			longFrames: deltas.filter((d) => d > 50).length,
			visibility: document.visibilityState,
			dpr: window.devicePixelRatio,
		});
		scene = null;
	}

	function frame(now) {
		if (active) {
			if (last !== 0) deltas.push(now - last);
			last = now;
			if (now >= until) finish(now);
			else scenes.draw(scene, now);
		} else {
			last = 0;
		}
		requestAnimationFrame(frame);
	}
	requestAnimationFrame(frame);

	function start(name, ms) {
		if (active) finish(performance.now());
		scenes.show(name);
		var now = performance.now();
		scene = name;
		startedAt = now;
		until = now + (typeof ms === "number" && ms > 0 ? ms : 3000);
		last = 0;
		deltas = [];
		longTasks = [];
		row = "";
		active = true;
		return JSON.stringify({
			ok: name !== "webgl" || scenes.webgl,
			scene: name,
			startedAt: now,
			until: until,
			visibility: document.visibilityState,
			webgl: scenes.webgl,
			webglReason: scenes.webglReason,
		});
	}

	window.__frames = {
		start: start,
		last: () => row,
		info: () =>
			JSON.stringify({
				ready: true,
				dpr: window.devicePixelRatio,
				width: window.innerWidth,
				height: window.innerHeight,
				visibility: document.visibilityState,
				webgl: scenes.webgl,
				webglReason: scenes.webglReason,
			}),
	};
})();
