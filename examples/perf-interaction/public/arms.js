/** The measured arms. Every interval uses the page clock; cross-window uses Date.now. */

/** Control: the cost of one paint probe, so a poll-quantized number has a stated floor. */
async function armCapture(n) {
	const times = [];
	for (let i = 0; i < n; i += 1) {
		const t = performance.now();
		await capture();
		times.push(performance.now() - t);
	}
	return stats(times);
}

/** 1. Keystroke to painted glyph, with the DOM-arrival split reported beside it. */
async function armKeystroke(n) {
	const glyph = document.getElementById("glyph");
	const input = document.getElementById("key");
	const domTimes = [];
	const paintTimes = [];
	const polls = [];
	for (let i = 0; i < n; i += 1) {
		glyph.textContent = "";
		input.value = "";
		// A timer, not rAF: a background webview may suspend its frame callbacks,
		// and an arm must never hang on a frame that will not arrive.
		await sleep(25);
		const baseline = await capture();
		const key = String.fromCharCode(65 + (i % 26));
		const t0 = performance.now();
		input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
		domTimes.push(performance.now() - t0);
		let png = baseline;
		let count = 0;
		while (performance.now() - t0 < 2000) {
			png = await capture();
			count += 1;
			if (png !== null && png !== baseline) break;
			await sleep(2);
		}
		polls.push(count);
		paintTimes.push(performance.now() - t0);
	}
	return { domArrival: stats(domTimes), painted: stats(paintTimes), capturePolls: stats(polls) };
}

/** 2. Click to handler. Synthetic and page-dispatched: a floor, not OS delivery. */
async function armClick(n) {
	const btn = document.getElementById("btn");
	let handlerAt = 0;
	const listener = () => void (handlerAt = performance.now());
	btn.addEventListener("click", listener);
	const gaps = [];
	const blocked = [];
	for (let i = 0; i < n; i += 1) {
		handlerAt = 0;
		const t0 = performance.now();
		btn.click();
		gaps.push(handlerAt - t0);
		handlerAt = 0;
		const b0 = performance.now();
		busy(20); // labelled control: a main thread held 20 ms before dispatch
		btn.click();
		blocked.push(handlerAt - b0);
	}
	btn.removeEventListener("click", listener);
	return { synthetic: stats(gaps), blocked20ms: stats(blocked) };
}

/** 3. Scroll a tall list for 3 s; count drawn frames and long frames. */
async function armScroll(ms) {
	const list = document.getElementById("list");
	for (let i = 0; i < 400; i += 1) {
		const row = document.createElement("div");
		row.textContent = `row ${i}`;
		list.append(row);
	}
	list.scrollTop = 0;
	const before = await capture();
	const deltas = [];
	let frames = 0;
	let last = 0;
	const start = performance.now();
	await Promise.race([
		new Promise((resolve) => {
			const tick = (now) => {
				if (last !== 0) deltas.push(now - last);
				last = now;
				frames += 1;
				list.scrollTop += 7;
				if (performance.now() - start < ms) requestAnimationFrame(tick);
				else resolve(undefined);
			};
			requestAnimationFrame(tick);
		}),
		// A suspended webview draws no frames; never let that hang the run.
		sleep(ms + 1500),
	]);
	const durationMs = performance.now() - start;
	const after = await capture();
	return {
		durationMs,
		frames,
		expectedFrames: Math.round((durationMs / 1000) * 60),
		droppedFrames: Math.round((durationMs / 1000) * 60) - frames,
		fps: frames / (durationMs / 1000),
		frame: stats(deltas),
		longFrames: deltas.filter((delta) => delta > 50).length,
		painted: before !== null && after !== null && before !== after,
	};
}

/** 4. window.create to first paint in the new window, via the new page's own clock. */
async function armWindowOpen(n) {
	const timesReady = [];
	const timesRaf = [];
	const timesCapture = [];
	const labelFor = (i) => `lat${i}`;
	for (let i = 0; i < n; i += 1) {
		const label = labelFor(i);
		const t0 = Date.now();
		const created = await window.crust.invoke("window", "create", {
			label,
			url: `/second.html?i=${i}`,
			width: 480,
			height: 320,
		});
		if (!created || created.ok !== true) continue;
		const mark = await waitForMark(i);
		if (mark) {
			if (Number.isFinite(mark.readyAt)) timesReady.push(mark.readyAt - t0);
			if (Number.isFinite(mark.firstRafAt)) timesRaf.push(mark.firstRafAt - t0);
		}
		let shot = null;
		const deadline = t0 + 2000;
		while (Date.now() < deadline) {
			shot = await capture(label);
			if (shot !== null && shot.length > 0) break;
			await sleep(2);
		}
		timesCapture.push(Date.now() - t0);
		await window.crust.invoke("window", "close", { label });
	}
	return {
		ready: stats(timesReady),
		firstRaf: stats(timesRaf),
		captureOk: stats(timesCapture),
	};
}

async function waitForMark(index) {
	const deadline = Date.now() + 2000;
	while (Date.now() < deadline) {
		try {
			const answer = await window.crust.invoke("latency", "marks");
			const found = answer && answer.marks ? answer.marks.find((m) => m.index === index) : null;
			if (found) return found;
		} catch {
			return null;
		}
		await sleep(5);
	}
	return null;
}

/** 5. A 20-step window resize; each step is one bridge call to the native window. */
async function armResize(steps) {
	const deltas = [];
	const paintCost = [];
	let frames = 0;
	let last = 0;
	let running = true;
	const tick = (now) => {
		if (!running) return;
		if (last !== 0) deltas.push(now - last);
		last = now;
		frames += 1;
		requestAnimationFrame(tick);
	};
	requestAnimationFrame(tick);
	for (let i = 0; i < steps; i += 1) {
		const t = performance.now();
		const width = 420 + (i % 2 === 0 ? 60 : 0);
		await window.crust.invoke("window", "setSize", { label: "main", width, height: 320 });
		paintCost.push(performance.now() - t);
		await sleep(25);
	}
	running = false;
	return {
		steps,
		frames,
		frame: stats(deltas),
		longFrames: deltas.filter((delta) => delta > 50).length,
		setSizeCost: stats(paintCost),
	};
}
