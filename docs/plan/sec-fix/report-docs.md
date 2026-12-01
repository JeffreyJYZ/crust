# Docs review — window.create declaration contract (merge `14be074`)

Question: do readers of SKILL.md, the window guide and the config reference learn
(a) a create target must be declared, (b) undeclared or over-broad labels are refused,
(c) what the two refusal codes mean?

## Window guide — `site/app/docs/guides/window/page.mdx`

- (a) Yes. Line 39: "The label must be declared first: a key in `windows` opens at startup, so a runtime child belongs in `security.grants` instead."
- (b) Yes. Line 39: "Its grants must be a subset of the caller's, or `create` answers `unauthorized-label`; an undeclared label answers `undeclared-window` (both 400)."
- (c) Yes. That sentence assigns each code its meaning; line 65 repeats both in the status mapping (`undeclared-window` and `unauthorized-label` → 400) and lists both among the `code` values. No gap.

## SKILL.md — `site/public/SKILL.md`

- (a) Gap. `windows[]` (lines 78-81) and `security` (104-138) document config shape and grants, but never say a runtime `window.create` label must be declared.
- (b) Gap. Neither refusal is mentioned anywhere.
- (c) Gap. `undeclared-window` and `unauthorized-label` are absent from the file, including the Failure codes block (598-606).

## Config reference — `site/app/docs/reference/config/page.mdx`

- (a) Partial gap. `windows` (40-55) and `security.grants` (129) are documented, but nothing connects them to a runtime `window.create` target.
- (b) Gap. Neither refusal is mentioned.
- (c) Gap. Neither code appears.

## Edit

One added bullet in the `security` section of `site/public/SKILL.md`, after the token-binding grant bullet: a runtime `window.create` target must be declared as a key in `grants` or a `windows[]` entry; its grants must be a subset of the caller's; an undeclared label answers `undeclared-window`, one with broader grants answers `unauthorized-label`, both before any document token exists. No other file changed; no API or modules reference touched.

## Gates

- `bun run site:build` — PASS. Next 16.4.6 compiled and prerendered 68 pages. The worktree needed a symlink for `site/node_modules` from the source checkout; the brief only symlinked the root `node_modules`.
- `bun run check:links` — PASS. 65 routes, every internal link resolves.
