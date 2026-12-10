/**
 * Window shaping for the visible run, kept out of the timing file. Centring and the floating level go
 * through the `window` plugin after a few presented frames, so a remembered frame cannot land on top,
 * and the read-back is checked rather than assumed: the run refuses unless position, size and level
 * all match what was asked for. Every invoke's `ok` is inspected; a refusal is a row, not silence.
 */
(() => {
	function preRoll(drawFrame, count) {
		return new Promise(function (resolve) {
			var seen = 0;
			function tick() {
				drawFrame();
				seen += 1;
				if (seen >= count) resolve();
				else requestAnimationFrame(tick);
			}
			requestAnimationFrame(tick);
		});
	}

	/**
	 * opts: { drawFrame, present, post, width, height }
	 * The window plugin speaks AppKit frame coordinates, origin bottom-left.
	 */
	function shapeThenRun(opts) {
		var W = opts.width;
		var H = opts.height;
		var sw = window.screen.width;
		var sh = window.screen.height;
		var wantX = Math.round((sw - W) / 2);
		var wantY = sh - Math.round((sh - H) / 2) - H;
		var sizeBefore = null;
		preRoll(opts.drawFrame, 3)
			.then(function () {
				return window.crust.invoke("window", "getSize", { label: "main" });
			})
			.then(function (reply) {
				sizeBefore = reply;
				return window.crust.invoke("window", "setPosition", {
					label: "main",
					x: wantX,
					y: wantY,
				});
			})
			.then(function (reply) {
				if (!reply || reply.ok !== true)
					throw new Error("setPosition " + JSON.stringify(reply));
				return window.crust.invoke("window", "setAlwaysOnTop", {
					label: "main",
					value: true,
				});
			})
			.then(function (reply) {
				if (!reply || reply.ok !== true)
					throw new Error("setAlwaysOnTop " + JSON.stringify(reply));
				return Promise.all([
					window.crust.invoke("window", "getPosition", { label: "main" }),
					window.crust.invoke("window", "getSize", { label: "main" }),
					window.crust.invoke("window", "isAlwaysOnTop", { label: "main" }),
				]);
			})
			.then(function (frames) {
				var readback = {
					position: frames[0],
					size: frames[1],
					alwaysOnTop: frames[2],
				};
				window.__sceneShape = readback;
				var pos = frames[0];
				var size = frames[1];
				var top = frames[2];
				// The frame includes the title bar; the page viewport is the content. So the size check is
				// that shaping did not change it, and the content size is verified in the page itself.
				var match =
					pos &&
					pos.ok !== false &&
					pos.x === wantX &&
					pos.y === wantY &&
					size &&
					size.ok !== false &&
					sizeBefore &&
					size.width === sizeBefore.width &&
					size.height === sizeBefore.height &&
					window.innerWidth === W &&
					window.innerHeight === H &&
					top &&
					top.alwaysOnTop === true;
				if (!match) {
					opts.post({
						error: "shape read-back refused",
						readback: readback,
						want: { x: wantX, y: wantY, width: W, height: H },
					});
					return;
				}
				opts.present(10000, 200);
			})
			.catch(function (error) {
				opts.post({ error: "shape failed: " + String(error) });
			});
	}

	window.__sceneShapeHelpers = { shapeThenRun: shapeThenRun };
})();
