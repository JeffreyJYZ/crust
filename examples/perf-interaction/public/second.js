/** Reports this window's own ready/first-frame timestamps to the parent's backend. */
(async function () {
	try {
		await window.crust.ready;
		const index = Number(new URLSearchParams(location.search).get("i"));
		// readyAt/firstRafAt were taken by core.js as early as this page allows.
		const wait = async () => {
			if (state.readyAt !== null && state.firstRafAt !== null) return;
			await new Promise((resolve) => setTimeout(resolve, 2));
			await wait();
		};
		const deadline = Date.now() + 1500;
		while ((state.readyAt === null || state.firstRafAt === null) && Date.now() < deadline) {
			await sleep(2);
		}
		await window.crust.invoke("latency", "mark", {
			index,
			readyAt: state.readyAt,
			firstRafAt: state.firstRafAt,
		});
	} catch {
		// A mark that never lands is reported by the parent as a missing sample.
	}
})();
