/**
 * The frame pipeline for the complex-scene probe, exactly as `scene-spec.md` orders it. `batched`
 * draws the 2000 sprites in one instanced call; `unbatched` draws the same 2000 sprites as 2000
 * calls, computing and uploading each transform on the CPU. Everything else, including the bloom
 * pass order (bright-pass at half resolution, horizontal 9-tap, vertical 9-tap, additive composite)
 * is identical between them.
 */
(() => {
	var S = window.__sceneGl;
	// Centre is the surface centre, as the Metal constants block fixes it; the spec's formulas are
	// relative to this point, so the scene stays the same picture at every surface size.
	var CENTER = [S.W / 2, S.H / 2];
	// Radii scale with the short side, exactly 1 on the 2560-tall reference surface.
	var SCALE = S.SCALE;
	var SPRITE = 48;
	var PARTICLE = 8;

	function set1(at, value) {
		// Kept as one helper so a missing uniform is a no-op rather than a throw.
		if (at !== undefined && at !== null) S.gl.uniform1f(at, value);
	}
	function set2(at, x, y) {
		if (at !== undefined && at !== null) S.gl.uniform2f(at, x, y);
	}
	function seti(at, value) {
		if (at !== undefined && at !== null) S.gl.uniform1i(at, value);
	}

	function background() {
		var p = S.use(S.programs().background);
		S.drawFull();
	}

	function spritesBatched(count, frame) {
		var p = S.use(S.programs().spriteInst);
		set1(p.u.uFrame, frame);
		set2(p.u.uRes, S.W, S.H);
		set2(p.u.uCenter, CENTER[0], CENTER[1]);
		set1(p.u.uSize, SPRITE);
		set1(p.u.uScale, SCALE);
		S.gl.drawArraysInstanced(S.gl.TRIANGLE_STRIP, 0, 4, count);
	}

	/** One call per sprite: the transform is computed and uploaded per draw, which is the variant. */
	function spritesUnbatched(count, frame) {
		var p = S.use(S.programs().spriteOne);
		set2(p.u.uRes, S.W, S.H);
		set1(p.u.uSize, SPRITE);
		for (var i = 0; i < count; i += 1) {
			var x = CENTER[0] + 600 * SCALE * Math.sin(0.013 * frame + i * 0.11);
			var y = CENTER[1] + 420 * SCALE * Math.cos(0.009 * frame + i * 0.07);
			var rot = 0.4 * Math.sin(0.02 * frame + i);
			set2(p.u.uPos, x, y);
			set1(p.u.uRot, rot);
			set1(p.u.uIndex, i);
			S.gl.drawArrays(S.gl.TRIANGLE_STRIP, 0, 4);
		}
	}

	function particles(count, frame) {
		var p = S.use(S.programs().particle);
		set1(p.u.uFrame, frame);
		set2(p.u.uRes, S.W, S.H);
		set2(p.u.uCenter, CENTER[0], CENTER[1]);
		set1(p.u.uSize, PARTICLE);
		set1(p.u.uScale, SCALE);
		S.gl.drawArraysInstanced(S.gl.TRIANGLE_STRIP, 0, 4, count);
	}

	function bloom(scene) {
		var bright = S.targets().bright;
		var blurA = S.targets().blurA;
		var blurB = S.targets().blurB;
		var p = S.use(S.programs().bright);
		S.bind(bright);
		S.bindTexture(0, scene, p.u.uScene);
		S.drawFull();
		var b = S.use(S.programs().blur);
		S.bind(blurA);
		S.bindTexture(0, bright, b.u.uSrc);
		set2(b.u.uDir, 1 / S.BW, 0);
		S.drawFull();
		S.bind(blurB);
		S.bindTexture(0, blurA, b.u.uSrc);
		set2(b.u.uDir, 0, 1 / S.BH);
		S.drawFull();
		return blurB;
	}

	function composite(scene, bloomed, present) {
		var p = S.use(S.programs().composite);
		if (present) {
			S.gl.bindFramebuffer(S.gl.FRAMEBUFFER, null);
			S.gl.viewport(0, 0, S.W, S.H);
		} else S.bind(S.targets().final);
		S.bindTexture(0, scene, p.u.uScene);
		S.bindTexture(1, bloomed, p.u.uBloom);
		S.drawFull();
	}

	/**
	 * One frame's work. `kind` is `clear` (empty), `quad` (one full-surface quad) or the content
	 * variants `batched` / `unbatched`. No completion call here: the driver owns the clock.
	 */
	function frame(kind, f, count, present) {
		var targets = S.targets();
		if (kind === "clear") {
			if (present) {
				S.gl.bindFramebuffer(S.gl.FRAMEBUFFER, null);
				S.gl.viewport(0, 0, S.W, S.H);
			} else S.bind(targets.final);
			S.gl.disable(S.gl.BLEND);
			S.gl.clearColor(0.043, 0.071, 0.125, 1);
			S.gl.clear(S.gl.COLOR_BUFFER_BIT);
			return;
		}
		if (kind === "quad") {
			if (present) {
				S.gl.bindFramebuffer(S.gl.FRAMEBUFFER, null);
				S.gl.viewport(0, 0, S.W, S.H);
			} else S.bind(targets.final);
			S.gl.disable(S.gl.BLEND);
			background();
			return;
		}
		var scene = targets.scene;
		S.bind(scene);
		S.gl.disable(S.gl.BLEND);
		S.gl.clearColor(0, 0, 0, 1);
		S.gl.clear(S.gl.COLOR_BUFFER_BIT);
		background();
		S.gl.enable(S.gl.BLEND);
		S.gl.blendFunc(S.gl.SRC_ALPHA, S.gl.ONE_MINUS_SRC_ALPHA);
		if (kind === "unbatched") spritesUnbatched(count, f);
		else spritesBatched(count, f);
		S.gl.blendFunc(S.gl.SRC_ALPHA, S.gl.ONE);
		particles(6000, f);
		S.gl.disable(S.gl.BLEND);
		composite(scene, bloom(scene), present);
	}

	window.__sceneDraw = { frame: frame, CENTER: CENTER, SPRITE: SPRITE };
})();
