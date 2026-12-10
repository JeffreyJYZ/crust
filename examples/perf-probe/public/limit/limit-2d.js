/**
 * Canvas2D surface for the limit probe: N filled rects per frame at the baseline geometry, then the
 * driver forces raster completion with `getImageData(0, 0, 1, 1)`. No shader, so the only levers are
 * rect count and the 2D rasteriser.
 */
(() => {
	var canvas = document.getElementById("c2d");
	var ctx = canvas.getContext("2d", { alpha: false });
	if (!ctx) {
		window.__limit2d = { ok: false, reason: "no 2d context" };
		return;
	}
	var W = canvas.width;
	var H = canvas.height;
	var RECT_W = 24;
	var RECT_H = 16;
	var COLORS = ["#3a6ea5", "#a53a6e"];

	function drawRects(n, tick) {
		ctx.clearRect(0, 0, W, H);
		for (let i = 0; i < n; i += 1) {
			ctx.fillStyle = COLORS[(i + tick) % 2];
			ctx.fillRect((i * 17 + tick) % W, (i * 13) % H, RECT_W, RECT_H);
		}
	}

	function complete() {
		return ctx.getImageData(0, 0, 1, 1);
	}

	window.__limit2d = {
		ok: true,
		drawRects: drawRects,
		complete: complete,
		info: () => ({ backing: [W, H] }),
	};
})();
