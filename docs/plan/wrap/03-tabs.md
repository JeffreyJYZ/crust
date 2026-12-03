# Tab strip in one window

The demo is a page wrapper: a local, bridge-served chrome page you control, and one native
browser surface per tab, placed below the chrome by insets. Tabs are surfaces, not windows.

## Why tabs are surfaces

The remote page must never receive a bridge credential, so it cannot be the app's page. The app's
page is the chrome: toolbar, tab strip, address field. Each tab is a `browser` surface at its own
label, and switching tabs hides one surface and shows another. Nothing is torn down on switch,
because a torn-down surface loses scroll position, form state and history.

This only works once two things exist, which is why the surface API lands first:

- `insets` bounds, so the surface re-lays out when the window resizes, without JavaScript
- `browser.update({ visible })`, so a tab can be hidden without being destroyed

## Contract the page relies on

```
browser.open({ label, url, insets })          one surface per tab
browser.update({ label, visible })            switch tabs, no teardown
browser.update({ label, insets })             re-apply geometry after a layout change
browser.navigate({ label, url })              address bar, same origin only
browser.state({ label })                      { url, title, canGoBack, isLoading } for the strip
browser.close({ label })                      close tab, release the surface
```

Labels are `tab-1`, `tab-2`, … and never reused, so a stale reply from a closed tab cannot be
mistaken for a live one. Every label carries the owner that opened it, so the ownership check from
wave 4 applies unchanged: a page cannot aim a command at another window's surface.

## Page structure

```
header
  tabstrip   a New tab button, then one role=tab button per tab, each with a
             sibling Close button named after that tab, and an active state
  toolbar    reload, address field, open-in-browser, all three disabled where the
             plugin has no command behind them (back and forward)
main         empty: the surfaces draw over this region, sized by insets
```

`insets` is the header's measured height at the top, zero elsewhere. The page measures it once and
after a layout change (`ResizeObserver` on the header), and re-applies it with
`browser.update({ insets })`. A window resize needs no page work at all, because the surface
resolves insets natively.

## Behaviour

- **New tab** is the strip's New tab button, and `Cmd/Ctrl+T` does the same thing. Both open the
  wrapped origin again and activate the new tab.
- **Close tab** closes the surface, removes the strip entry, and activates its neighbour. Closing
  the last tab leaves the chrome with no surface rather than quitting, so the address bar still
  works.
- **Switch tab** hides the outgoing surface and shows the incoming one, both by label.
- **Address bar** navigates the active surface. A URL outside the allowlisted origin is refused by
  the plugin with its own code; the page keeps that refusal as one value (border, tooltip and
  sentence) and clears it together on an edit, a successful navigation, a switch or a close. The
  slow state poll does not overwrite the sentence.
- **Title** comes from `browser.state` on navigation and on a slow poll, because a page can change
  its own title without telling anyone.
- **Keyboard** is a shortcut for what the strip already offers: `Cmd/Ctrl+T` new tab, `Cmd/Ctrl+W`
  close tab, `Cmd/Ctrl+L` focus the address field, `Cmd/Ctrl+1..9` select a tab. No native menu
  entry is needed for the demo.
- **Links with `target=_blank`** never become a second webview. A target outside `browser.origins`
  is refused and reported as a popup event; the page shows a banner naming the host and open it only
  when the person clicks, because remote content can raise that event with any URL. Only the banner
  button calls `opener.openUrl`.

## Persistence, and what is deliberately absent

Tabs are not restored across launches in the first version. A restored tab is a surface opened
before the page has a chance to fail, and a URL that no longer resolves would leave a blank tab
with no explanation. Session restore is a later lane, and it needs a state file plus a rule for a
failed load.

Per-site cookie isolation is not built either. A wrap app names one origin, so a second store has
nothing to separate it from. The app's default persistent store is what keeps a wrapped site logged
in, and that is the behaviour a wrapper needs.

## Proof

- unit: tab list state, active tab after close, label allocation never reuses a label
- darwin: `bun run e2e-browser` extended with open, hide, show, close
- linux: `bun run linux/proof-browser` with the same sequence
- windows: `bun run windows/browser` with the same sequence

Only a real window can prove the geometry, so each platform proof resizes the window after opening
a surface and asserts the surface still sits below the header.