# Report — bound the download history

## Cap and eviction

`MAX_FINISHED_DOWNLOADS = 64` lives in `src/plugins/downloads.ts`, next to the plugin's scheme check.
`prune()` runs after every settle. It counts rows whose status is not `downloading`, then deletes the
oldest settled rows in `Map` insertion order until only 64 remain. Live rows are skipped, so a caller
waiting on a download never loses its row. `list()` is unchanged and still returns every row left in
the map; the map itself is now bounded, so no summary API was invented.

## Files on cancel and completion

`removePartial(id)` asks the adapter for the half-written path and calls `rmSync(path, { force: true })`.
It is called only after a native `failed` event and after a successful `cancel`; a `finished` event
never calls it. A finished file is the product the user asked for and stays on disk.

The plugin cannot name a WebKit destination on its own: `DownloadEntry.path` is empty until a
`finished` event carries it. `src/platform/darwin/downloads.ts` therefore tracks the path it answered
at the `DL_ASK` callback, keyed by the id it resolved from the native token. On `finished` it drops
that path; on `failed` it stays available for one `partialPath(id)` take. `cancel` leaves it for the
plugin's take as well. `DownloadsWithPartial` is an internal interface on the darwin adapter; the
command shapes and the public `DownloadsAdapter` contract are unchanged. The fake adapter in the
plugin suite implements the same one-shot take so the proof needs no WebKit.

## Other platforms

`src/platform/linux` and `src/platform/windows` have no downloads adapter and no download map; the
only match for "download" in either tree is a message in `windows/preflight.test.ts`. There is no
second copy of the defect to fix.

## Tests

In `src/plugins/downloads-bound.test.ts` (a sibling, because `downloads.test.ts` was already at the
repo's 200-line cap; that file is left untouched):

- `only the newest MAX_FINISHED_DOWNLOADS settled rows remain` — cap with oldest dropped.
- `a download still in flight is never evicted by settled rows` — live row survives.
- `cancel and failure remove partial files, completion keeps its file` — disk proof for all three endings.

In `src/platform/darwin/downloads.test.ts`:

- `an id WebKit never told a destination has no partial file` — the seam invents no path.

## Gate

Green: `bun test src/plugins/downloads.test.ts` (11 pass), `bun test src/plugins/downloads-bound.test.ts`
(3 pass), `bun test src/platform/darwin/downloads.test.ts` (6 pass), and a scoped
`bun check` over the five source/test files I touched (no type errors).

Full `bun check` stopped before typechecking on `scripts/build-native/plan.ts`, an untracked file
owned by another lane; its template literals are mid-edit. Nothing in that file was touched here.
