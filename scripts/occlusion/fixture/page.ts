/**
 * The injected driver. Two clocks run from document start: rAF frames (the thing WebKit suspends)
 * and a setInterval beat (which keeps running, proving the page itself is alive when frames stop).
 * Every observation is reported through the backend's `report` command, so the harness reads stdout
 * and never needs a screenshot or an accessibility tree.
 */
import {
	ARM_A_SAMPLE_MS,
	ARM_B_SAMPLE_MS,
	ARM_B_TTL_MS,
	C_TTL_MS,
	D_EXPIRY_WAIT_MS,
	D_TTL_MS,
	SAMPLE_MS,
	SETTLE_MS,
	WINDOW_LABEL,
} from "../constants.ts";

const PRELUDE = `var LABEL = ${JSON.stringify(WINDOW_LABEL)};
var frames = 0, beats = 0;
(function tick(){ frames++; requestAnimationFrame(tick); })();
setInterval(function(){ beats++; }, 100);

function ask(plugin, command, args) {
	return window.crust.invoke(plugin, command, args).then(function(value){
		return { how: "resolved", value: value };
	}).catch(function(error){
		return { how: "rejected", code: error && error.code, message: error && error.message };
	});
}

function report(tag, value) {
	return window.crust.invoke("report", { line: tag + " " + JSON.stringify(value) });
}

function wait(ms) {
	return new Promise(function(resolve){ setTimeout(resolve, ms); });
}

async function sample(ms) {
	var at = frames, bt = beats, started = Date.now();
	await wait(ms);
	return { frames: frames - at, beats: beats - bt, ms: Date.now() - started };
}

function focus() {
	return { focus: document.hasFocus(), visibility: document.visibilityState };
}

async function done(arm) {
	await report("done", { arm: arm, total: frames });
	try { await window.crust.invoke("window", "close", { label: LABEL }); } catch (e) {}
}

function capture() {
	return ask("window", "capture", { label: LABEL, ignoreOcclusion: true });
}
`;

const ARM_A = `async function armA() {
	await wait(${SETTLE_MS});
	var s = await sample(${ARM_A_SAMPLE_MS});
	await report("A.sample", s);
	await report("A.focus", focus());
	await done("A");
}
`;

const ARM_B = `async function armB() {
	var hold = await ask("testing", "hold", { label: LABEL, ttlMs: ${ARM_B_TTL_MS} });
	await report("B.hold", hold);
	await wait(${SETTLE_MS});
	var s = await sample(${ARM_B_SAMPLE_MS});
	await report("B.sample", s);
	await report("B.focus", focus());
	await done("B");
}
`;

/** Explicit release: one capture, one post-release poll. The TTL outlives the whole sequence. */
const ARM_C = `async function armC() {
	await report("C.focus", focus());
	var hold = await ask("testing", "hold", { label: LABEL, ttlMs: ${C_TTL_MS} });
	await report("C.hold", hold);
	if (!hold.value || hold.value.ok !== true) { await done("C"); return; }
	await wait(${SETTLE_MS});
	await report("C.during", await sample(${SAMPLE_MS}));
	// Named errors while the label is still active, then the explicit release.
	await report("C.duplicate", await ask("testing", "hold", {
		label: LABEL, ttlMs: ${C_TTL_MS},
	}));
	await report("C.badttl", await ask("testing", "hold", { label: LABEL, ttlMs: 0 }));
	await report("C.ghost", await ask("testing", "release", { label: "ghost" }));
	await report("C.release", await ask("testing", "release", { label: LABEL }));
	await wait(${SETTLE_MS});
	await report("C.afterRelease", await sample(${SAMPLE_MS}));
	await report("C.shotAfterRelease", await capture());
	await done("C");
}
`;

/** TTL expiry: no explicit release succeeds; the timer itself must restore the bit. */
const ARM_D = `async function armD() {
	await report("D.focus", focus());
	var hold = await ask("testing", "hold", { label: LABEL, ttlMs: ${D_TTL_MS} });
	await report("D.hold", hold);
	if (!hold.value || hold.value.ok !== true) { await done("D"); return; }
	await wait(${SETTLE_MS});
	await report("D.during", await sample(${SAMPLE_MS}));
	await wait(${D_EXPIRY_WAIT_MS});
	await report("D.expired", await ask("testing", "release", { label: LABEL }));
	await report("D.afterExpiry", await sample(${SAMPLE_MS}));
	await report("D.shotAfterExpiry", await capture());
	await done("D");
}
`;

const MAIN = `(async function(){
	var arm = "A";
	try { arm = await window.crust.invoke("arm", {}); } catch (e) {}
	var run = arm === "D" ? armD : arm === "C" ? armC : arm === "B" ? armB : armA;
	try { await run(); } catch (error) {
		await report("crash", { arm: arm, message: String((error && error.message) || error) });
	}
})();
`;

export const PAGE_SOURCE = `${PRELUDE}\n${ARM_A}\n${ARM_B}\n${ARM_C}\n${ARM_D}\n${MAIN}`;
