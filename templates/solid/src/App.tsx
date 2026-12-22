import { createSignal, onSettled } from "solid-js";

type Answer = { text: string; ok: boolean } | null;

export function App() {
	const [answer, setAnswer] = createSignal<Answer>(null);

	// onSettled runs after first settle; ready resolves on first handshake.
	onSettled(() => {
		let alive = true;
		window.crust.ready
			.then(() => window.crust.invoke<string>("greet", { name: "solid" }))
			.then((value) => {
				if (alive) setAnswer({ text: String(value), ok: true });
			})
			.catch((error: unknown) => {
				if (alive) {
					setAnswer({
						text: error instanceof Error ? error.message : String(error),
						ok: false,
					});
				}
			});
		return () => {
			alive = false;
		};
	});

	const shown = () => answer();

	return (
		<main class="card">
			<p class="eyebrow">crust + solid</p>
			<h1>Window, bridge, handler.</h1>
			<p class="lede">
				This page was built by Vite, embedded in the app bundle, and served by the
				bridge. The line below is the backend's answer.
			</p>
			<p
				class={shown() === null ? "answer" : `answer ${shown()?.ok ? "ok" : "bad"}`}
				aria-live="polite"
			>
				{shown() === null ? "asking the backend…" : shown()?.text}
			</p>
		</main>
	);
}