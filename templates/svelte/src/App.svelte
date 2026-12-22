<script>
	import { onMount } from "svelte";

	let answer = $state(null);

	onMount(() => {
		let alive = true;
		window.crust
			.invoke("greet", { name: "svelte" })
			.then((value) => {
				if (alive) answer = { text: String(value), ok: true };
			})
			.catch((error) => {
				if (alive)
					answer = { text: error instanceof Error ? error.message : String(error), ok: false };
			});
		return () => {
			alive = false;
		};
	});
</script>

<main class="card">
	<p class="eyebrow">crust + svelte</p>
	<h1>Window, bridge, handler.</h1>
	<p class="lede">
		This page was built by Vite, embedded in the app bundle, and served by the bridge. The line
		below is the backend's answer.
	</p>
	<p
		class="answer"
		class:ok={answer !== null && answer.ok}
		class:bad={answer !== null && !answer.ok}
		aria-live="polite"
	>
		{answer === null ? "asking the backend…" : answer.text}
	</p>
</main>
