# Audit report: svelte-vue lane

## Files audited

- `templates/svelte/src/App.svelte`
- `templates/svelte/src/main.ts`
- `templates/svelte/src/style.css` (new)
- `templates/svelte/index.html`
- `templates/svelte/crust.config.ts`
- `templates/svelte/vite.config.ts`
- `templates/svelte/package.json`
- `templates/svelte/gitignore`
- `templates/svelte/main.ts`
- `templates/vue/src/App.vue`
- `templates/vue/src/main.ts`
- `templates/vue/src/style.css` (new)
- `templates/vue/index.html`
- `templates/vue/crust.config.ts`
- `templates/vue/vite.config.ts`
- `templates/vue/package.json`
- `templates/vue/gitignore`
- `templates/vue/main.ts`

## Defects found and fixes applied

1. `src/App.svelte`: removed `colors`/`mono`/`sans` objects and all giant inline `style="..."` attributes. Replaced with `<main class="card">`, `<p class="eyebrow">crust + svelte</p>`, `<h1>Window, bridge, handler.</h1>`, shared Vite lede, and `<p class="answer" class:ok/ class:bad>` with `aria-live="polite"`. Kept `$state`, `onMount`, `alive` cleanup, `invoke("greet", { name: "svelte" })`.
2. `src/App.vue`: removed `colors`/`mono`/`sans` and all `:style` template literals. Replaced with class-based card markup and `:class` binding for `ok`/`bad`. Kept `<script setup lang="ts">`, `onMounted`, `ref<Answer>(null)`, `invoke("greet", { name: "vue" })`, `aria-live="polite"`, `Answer` type.
3. `src/main.ts` (both): removed `document.body.style` margin/background matchMedia lines; kept locale `lang`/`dir` binding, mount calls, and `#app` missing errors. Added `import "./style.css"`.
4. `src/style.css` (both, new): added the canonical shared CSS verbatim.
5. `index.html` (both): removed hardcoded `lang="en" dir="ltr"`; kept `id="app"` and script entry. Set neutral `lang="und" dir="auto"` so the runtime binding still has valid targets (and the i18n template contract still sees the attributes).
6. Other files (`crust.config.ts`, `vite.config.ts`, `package.json`, `gitignore`, `main.ts`): audited; no changes needed. Tokens/scripts intact.

## Additional fix (post-audit)

- `src/style.css` (both): changed body layout from `display: grid; place-items: center;` to `display: flex; align-items: center; justify-content: center;` so the card is horizontally centered. Added `#root, #app { display: contents; }` so the card itself is the centered flex item. Both files remain byte-identical.

## Unverified items

- Visual rendering not verified (no build/run performed). Coordinator should render both scaffolds to confirm card layout, light/dark theme, and answer ok/bad coloring.
- Svelte template uses Svelte 5 `$state` rune syntax; not type-checked here (no svelte compiler run). Coordinator should build `templates/svelte` to confirm.
- Vue template not type-checked here; coordinator should build `templates/vue`.
- The i18n template test's owned-template presence check still passes for svelte/vue (empty attributes). React lane owns the react index.html failure shown by that test.
"