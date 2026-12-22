# Lane svelte-vue: Svelte and Vue scaffolds

Read `/Users/jyz/dev/crust/docs/plan/boilerplate-audit-2026-12-22/briefs/shared.md` first. Follow every rule there.

Own only:
- `templates/svelte/**`
- `templates/vue/**`

Do not edit tests, docs, other templates, briefs or other reports.

Audit every file in your scope and fix every defect against the shared visual contract:
1. Add `src/style.css` with the canonical CSS to each template and import it from `src/main.ts`.
2. `templates/svelte/src/App.svelte`: remove the `colors`/`mono`/`sans` objects and every giant inline `style="..."` attribute. Use `<main class="card">`, `<p class="eyebrow">crust + svelte</p>`, `<h1>Window, bridge, handler.</h1>`, the Vite lede from the shared brief, and an answer `<p>` with `class="answer"` plus `class:ok`/`class:bad` (or equivalent class binding) based on the answer state. Keep `$state`, `onMount`, the `alive` cleanup, `invoke("greet", { name: "svelte" })`, and `aria-live="polite"`. Keep `<script>` compatible with the current Svelte version; do not add a tsconfig or dependency.
3. `templates/svelte/src/main.ts`: remove the `document.body.style` margin/background matchMedia lines; keep the locale `lang`/`dir` binding, `mount(App, { target })`, and the `svelte: index.html has no #app element` error. Remove hardcoded `lang="en" dir="ltr"` from `index.html`; keep `id="app"` and script entry.
4. `templates/vue/src/App.vue`: remove the `colors`/`mono`/`sans` objects and every giant `:style="..."` template literal. Use `<main class="card">`, `<p class="eyebrow">crust + vue</p>`, `<h1>Window, bridge, handler.</h1>`, the Vite lede, and `class="answer"` plus a dynamic class binding for `ok`/`bad` on the answer `<p>`. Keep `<script setup lang="ts">`, `onMounted`, `ref<Answer>(null)`, `invoke("greet", { name: "vue" })`, `aria-live="polite"`, and the `Answer` type.
5. `templates/vue/src/main.ts`: remove the `document.body.style` margin/background matchMedia lines; keep the locale binding, `createApp(App).mount(target)`, and the `vue: index.html has no #app element` error. Remove hardcoded `lang="en" dir="ltr"` from `index.html`; keep `id="app"` and script entry.
6. Audit all remaining files in both templates for formatting: expanded objects, lines <=100 chars, no trailing whitespace, newline at EOF, comments only where they name a real trap. Keep config tokens and scripts unchanged.

Write a concise audit report to `docs/plan/boilerplate-audit-2026-12-22/reports/svelte-vue.md` listing every file audited, defects found, fixes applied, and anything the coordinator must verify by building/rendering. Run targeted foreground checks only; do not run the full gate, do not commit or push. In your final message list changed files and checks run.
