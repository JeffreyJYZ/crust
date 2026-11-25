/** Window-open arm, kept apart so arms.js stays under the file cap. Uses the
    page-clock helpers from core.js; the timestamps come from the new page. */

async function armWindowOpen(n) {
	const timesReady = [];
	const timesRaf = [];
	const timesCapture = [];
	for (let i = 0; i < n; i += 1) {
		const label = `lat${i}`;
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
		const deadline = t0 + 1000;
		while (Date.now() < deadline) {
			shot = await capture(label);
			if (shot !== null && shot.length > 0) break;
			await sleep(2);
		}
		timesCapture.push(Date.now() - t0);
		await window.crust.invoke("window", "close", { label });
		if (i % 10 === 9 && state.result) {
			await report({ ...state.result, progress: { windowOpen: i + 1 } });
		}
	}
	return { ready: stats(timesReady), firstRaf: stats(timesRaf), captureOk: stats(timesCapture) };
}

async function waitForMark(index) {
	const deadline = Date.now() + 1500;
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
