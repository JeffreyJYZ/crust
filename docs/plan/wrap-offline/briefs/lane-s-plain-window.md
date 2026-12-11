# Lane S: the wrapped app should look like a plain app window

Owner's words: a wrapped app should be a plain window, maybe a top bar that says Crust, and nothing
else. Today `templates/wrap` renders browser chrome: tabs, an address-like bar, gradients and motion,
so a wrapped site looks like a slop browser skin rather than an app.

## Target

- Window background: one neutral colour per scheme, dark and light, following
  `prefers-color-scheme`. No gradient, no vignette, no glow, no animated entrance.
- One top bar, exactly the height of the macOS title bar (28 points), spanning the window edge to
  edge: a plain grey fill, no gradient, no shadow, no border except the hairline under it, and the
  label centred in it as the window title would be.
- Label: white text, small and quiet, 12 to 13 points, the app name from the config, defaulting to
  `crust` when the app has none. That label is the customisable part: changing the config name changes
  the bar text and nothing else.
- Light mode keeps the same bar height and structure with the system light grey and near-black text,
  because white on light grey is unreadable; both are tokens, not one hardcoded colour.
- The site fills the rectangle below the bar. No padding frame, no rounded window-like card, no
  drop shadow inside the window.
- Back and forward stay available through the keyboard shortcuts that already exist; they lose their
  visible buttons.
- Dark mode first, light mode correct, both from the same tokens.

## What to remove

`public/tabs.js`, `public/motion.css`, `public/bar.css` and `public/layout.js` as they exist now if
they only carry that chrome; keep or rewrite whatever the surface still needs. Delete rather than
leave dead selectors, and delete their tests with them.

## What must keep working

- the `browser` surface creation, its origin gate, back and forward, close ending the app
- the entry path from `crust.config.ts`
- `bun run e2e:wrap-appearance` and any other wrap e2e, updated to the new minimal look rather than
  deleted

## Proof

A captured frame of the window with a real page loaded, plus the same window in light and dark, and
the e2e updated and passing. Capture through crust's own `window.capture` with activation disabled, or
the existing wrap e2e harness; do not leave a window on the owner's screen.

## Rules

- Own `templates/wrap/**`, the wrap e2e files, and the docs pages that describe the chrome.
- Do not touch `src/cli/wrap-bundle*`, `src/cli/wrap-refs.ts` or `src/cli/wrap-rewrite.ts`; another
  lane owns those.
- One tree, no worktree. No sleep, no sed, no python3, no force-push, no tag or release.
- `bun check` and `bun run check:lines` pass. Open a PR with `--body-file` from a scratch file and
  report the frames and the PR URL.