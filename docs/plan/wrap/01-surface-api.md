# Browser surface API: insets and update

Two additions to `crust:browser` let a chrome page (toolbar plus tab strip) sit above a native
browser surface and swap tabs without rebuilding the surface.

## Contract

### `browser.open` geometry

`open` takes exactly one geometry form:

- `bounds: { x, y, width, height }` — the absolute rectangle in window points. Unchanged from the
  first browser wave; every existing caller keeps working.
- `insets: { top, right, bottom, left }` — four margins resolved by the platform against the host
  content view. The platform re-resolves them when the window resizes.

Both at once is a `bad-request`; neither is a `bad-request`. A negative margin is a `bad-request`.

### `browser.update`

`update({ label, insets?, bounds?, visible? })` changes one surface in place:

- `insets` or `bounds` re-places the surface. Both at once is a `bad-request`; an empty patch is a
  `bad-request`.
- `visible: false` hides the surface: not drawn, not hit-tested, still alive. `visible: true`
  restores it at the last geometry. A hidden surface keeps its state, so `state` answers and
  `close` tears it down normally.
- The owner check is the same one every surface command makes. A label another window opened stays
  `not-found`, including for a hidden surface.

### Reachability

A plugin command's capability action is `<plugin>:<command>`, so the registered command name is
exactly `update` and the action is `browser:update`. The browser e2e fixture
(`scripts/browser/fixture.ts`) declares `{ name: "browser", actions: ["browser:*"] }` and grants it
to `main`, so the page path is authorised. `src/bridge/browser-capability.test.ts` proves the
bridge accepts `browser:update` with the grant and refuses it by name without one.

## What each platform does

### macOS (darwin)

- `shim/browser.c` gains `shim_browser_view_set_insets(view, web, content, top, right, bottom,
  left)`. It reads the content view's `bounds` and `isFlipped`, frames the host at the margins, and
  frames the webview inside it.
- The host and the webview get the autoresizing mask `NSViewWidthSizable | NSViewHeightSizable`
  (18) with every margin fixed. The four margins are the insets, so AppKit re-resolves both frames
  on every superview resize with no observer and no callback into JS.
- An absolute `setBounds` clears the mask (0), so a window resize never moves a surface the app
  positioned itself.
- `shim_browser_view_set_hidden(view, hidden)` sends `setHidden:`. A hidden view is not drawn and
  not hit-tested and stays in the hierarchy.

### Windows

- `shim/57_browser.c` gains a small table keyed by child `HWND` holding the parent and the four
  margins. `shim_child_set_insets` resolves the parent's `GetClientRect` minus the margins and
  `SetWindowPos`es the child.
- `shim/20_class.c`'s `WM_SIZE` calls `shim_child_relayout(parent)` after resizing the app's own
  controller, so every inset child is re-placed at the new client size. Absolute children are not
  in the table and never move.
- `shim_child_set_visible` is `ShowWindow(SW_SHOW / SW_HIDE)`. Hidden is not drawn and not
  hit-tested; the child and its controller stay alive.

### Linux

- `shim/42_host.c` gains `shim_webview_place_insets(box, web, top, right, bottom, left)`. The
  webview becomes a direct `GtkOverlay` child with `hexpand`/`vexpand` on, `halign`/`valign` FILL,
  and the four margins. GtkOverlay allocates an overlay child the box minus its margins, so a
  window resize re-resolves the rectangle with no handler in C.
- An absolute `shim_webview_place` still uses the `GtkFixed` wrapper and clears the end/bottom
  margins, so the two forms cannot fight.
- `shim_webview_set_visible` is `gtk_widget_set_visible`. Hidden is not drawn and not hit-tested;
  the widget stays alive.

## What only a real window can prove

A fake can prove the call order and the store rules. It cannot prove:

- a window resize actually re-resolves an inset surface (AppKit autoresizing, Win32 `WM_SIZE`,
  GtkOverlay allocation);
- a hidden surface is genuinely not hit-tested (a click reaches the page behind it);
- opening and closing many surfaces leaves no native view, controller or table entry behind;
- a detached window tears every surface down with it.

## CI and e2e jobs

- macOS: `bun run e2e:browser` (`scripts/e2e-browser.ts`) — a real second WKWebView in a real
  window. The fixture now calls `update({ visible })` and the run asserts both answers.
- Linux: `scripts/linux/proof-browser.ts` on the ubuntu gate — a real `WebKitWebView` in a real
  `GtkOverlay`, with GTK's own allocation read back.
- Windows: `scripts/windows/browser.ts` on the windows gate — a real child HWND and WebView2
  controller.

The per-platform adapter suites (`src/platform/*/browser-update*.test.ts`) run everywhere without a
GUI and cover the wiring, the owner check, and the hidden-surface store rules.