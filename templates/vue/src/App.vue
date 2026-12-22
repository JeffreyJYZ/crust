<script setup lang="ts">
import { onMounted, ref } from "vue";

type Answer = { text: string; ok: boolean } | null;

const answer = ref<Answer>(null);

onMounted(() => {
	window.crust
		.invoke("greet", { name: "vue" })
		.then((value) => {
			answer.value = { text: String(value), ok: true };
		})
		.catch((error: unknown) => {
			answer.value = {
				text: error instanceof Error ? error.message : String(error),
				ok: false,
			};
		});
});
</script>

<template>
	<main class="card">
		<p class="eyebrow">crust + vue</p>
		<h1>Window, bridge, handler.</h1>
		<p class="lede">
			This page was built by Vite, embedded in the app bundle, and served by the bridge. The line
			below is the backend's answer.
		</p>
		<p
			class="answer"
			:class="{ ok: answer !== null && answer.ok, bad: answer !== null && !answer.ok }"
			aria-live="polite"
		>
			{{ answer === null ? "asking the backend…" : answer.text }}
		</p>
	</main>
</template>
