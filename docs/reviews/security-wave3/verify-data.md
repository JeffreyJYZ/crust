# Verification — finding 7, finding 9, and the "already fixed" claims

Scope: read-only re-check of `docs/reviews/security-wave3/00-findings.md` against the current tree.
No tests were run; every verdict below comes from reading source and test files.

## 7 — download history grows without a limit

**Verdict: confirmed but overstated.** `src/plugins/downloads.ts:37` creates
`const entries = new Map<string, DownloadEntry>();`. The only insert is `src/plugins/downloads.ts:111`:
`entries.set(id, entry);`. Every terminal transition mutates the same record in place —
`entry.status = "finished"` / `"failed"` at `src/plugins/downloads.ts:58,64`, and
`entry.status = "cancelled"` at `src/plugins/downloads.ts:135`. There is no `entries.delete`, no
`entries.clear`, and no `dispose` on the plugin: `src/plugins/downloads.ts:156` returns
`definePlugin({ name: "downloads", commands })` only. The whole map is handed back at
`src/plugins/downloads.ts:83`:
`return { ok: true, directory, downloads: [...entries.values()] };`.
That is a fresh array of the current entry objects, not the map by reference; the bridge serialises it,
so the page receives a snapshot. `list()` also mutates live entries' progress before returning
(`src/plugins/downloads.ts:76-82`), but does not drop any.

Real growth bound: an unbounded map of small metadata rows. `src/plugins/downloads-types.ts:11-21`
defines the entry as `{ id: string; url: string; path: string; status; progress: number; error?: string }`
— ids, two short strings, a path string, a status and a number. A finished entry holds the destination
path, not bytes, not a buffer, and not a WebKit handle. So 10 000 entries means 10 000 small records and
a 10 000-row JSON response, not 10 000 retained file handles. No window-close, app-quit or plugin-dispose
path clears the map; the process lifetime is the bound.

Neighbouring surfaces:
- Completed bytes are left on disk. `src/platform/darwin/downloads.ts:42-47` says of its path set:
  "Never pruned: once WebKit writes one it is on disk anyway, and the set holds a few dozen short strings
  at worst." That `reserved` Set is another never-pruned structure, but it is bounded in practice by
  distinct suggested names. `uniquePath` at `src/platform/darwin/downloads.ts:54-75` only reserves names;
  crust has no deletion of the written files.
- The native delegate array is fixed, not growing: `src/platform/darwin/shim/downloads/00_prelude.c:20,29`
  defines `#define DL_SLOTS 32` and `static obj_t dl_downloads[DL_SLOTS];`. The JS-side token maps are
  cleared on completion: `src/platform/darwin/downloads.ts:114-118` does `ids.delete(token)` and
  `tokens.delete(id)`.
- Other bounded structures read: `src/bridge/server/events.ts:21` (`EVENT_HIGH_WATER_MARK = 256`) with
  the full-queue skip at `:104`; `src/plugins/sidecar-control.ts:88-91` deletes the live record on exit;
  `src/plugins/shell.test.ts:141-154` documents the 500-line output ring. No other unbounded native
  array was found in the inspected surfaces.

## 9 — the four claimed test gaps

1. **Shell test for a child ignoring SIGTERM — wrong as worded; narrower gap confirmed.**
   `src/plugins/shell-reap.test.ts:22-24` builds a child with `trap '' TERM; exec sleep 60`, and
   `:122` / `:132` test `app.quit()` and SIGTERM-on-app against it. So "not a child that ignores
   SIGTERM" is false across the shell suite. What is *not* tested is `shell.kill()` escalation: the only
   kill test is `src/plugins/shell.test.ts:100-112`, whose child is `sleep 0.1` and which asserts
   `signal: "SIGTERM"`. The review likely meant that narrower gap; state it that way.
2. **Descendant keeping the pipes open — confirmed.** Test names in `src/plugins/shell.test.ts`
   (`:22-159`), `src/plugins/shell-stream.test.ts` (`:17-163`), `src/plugins/shell-reap.test.ts`
   (`:122,132`), `src/plugins/shell-attacks.test.ts` (`:31-144`) and `src/plugins/shell-env.test.ts`
   (`:21-76`) cover spawn, kill, list, stdin, streaming, reap, path attacks and env attacks. None
   spawns a descendant that inherits stdout/stderr after the direct child exits.
3. **Sidecar descendants and unbounded output — confirmed.** `src/plugins/sidecar.test.ts:41-99` has
   nine tests (declaration, path escape, spawn output, exit, signal); `src/plugins/sidecar-control.test.ts`
   covers stdin, list, kill and SIGKILL escalation at `:46,54,62,70,86,97,111,125`;
   `src/plugins/sidecar-reap.test.ts:142,152` covers quit/restart. No descendant-holds-pipes or
   flood/output-cap test exists. The untested code is real: `src/plugins/sidecar-process.ts:22-37`
   `streamText` reads until `done` with no size cap or backpressure.
4. **Downloads pruning test — confirmed absent.** `src/plugins/downloads.test.ts:29-190` tests
   not-implemented, start, url refusal, finish/fail events, progress, cancel, setDirectory and sibling
   containment; `src/plugins/downloads-scope.test.ts:31,44,59,79` covers destination scope;
   `src/plugins/updater-download.test.ts:13-117` covers updater signatures. None names pruning, a cap,
   or eviction of old entries — consistent with finding 7 having no prune to test.

## The five "already fixed" claims, re-read

| Claim | Verdict | What was actually read |
| --- | --- | --- |
| `build.assets` and `app.icon` reject paths outside the project | **already fixed** | `src/config/validate-build.ts:20-25` fails `build.assets` unless `isContainedRelative`; `src/config/validate-app.ts:19-24` does the same for `app.icon`; `src/config/path-rule.ts:9-14` rejects absolute, drive-letter, UNC and any `..` segment. |
| CSP validation accounts for `script-src-elem` | **already fixed** | `src/config/validate-security.ts:89-93` documents the browser resolution order; `:112-125` collects `script-src-elem`, `script-src`, `default-src` and returns `elem ?? script ?? fallback`; `:103-104` names `script-src-elem` in the refusal. `src/config/hunt21-security.test.ts:23-48` pins the precedence. |
| Duplicate configured window labels are rejected | **already fixed** | `src/config/validate-windows.ts:33` `const seen = new Set<string>();` and `:40-45` `if (seen.has(label)) v.fail(..., "a label no other window uses", label);`. Runtime also refuses: `src/plugins/window-create.ts:100` `if (native.list().includes(options.label)) return duplicateLabel(options.label);`. |
| Shell executable and working-directory checks use real paths | **already fixed** | `src/plugins/shell-resolve.ts:8` imports `realpathSync`; `:35-41` `real()`; `:75-76` canonicalises `cwdRoot`; `:84-101` `resolveCwd` compares the `real()` answer inside the root; `:151-160,163-174` `resolveProgram` checks allow-list membership against real paths. `src/plugins/shell-attacks.test.ts:40-58,128-139` exercises symlink and symlinked-cwd escapes. |
| Child processes are tracked and reaped on shutdown | **already fixed** | `src/child-reap.ts:20-31` `live` set and `trackChild`; `:45-60` `reapChildren`; `:67-77` `process.on("exit", () => void reapChildren("SIGKILL"))` plus SIGTERM/SIGINT handlers. Call sites: `src/plugins/shell.ts:7,74`, `src/plugins/sidecar.ts:8,30`, `src/plugins/sidecar-control.ts:8,83`, `src/plugins/pty.ts:12,77`. `src/plugins/shell-reap.test.ts:122,132` and `src/plugins/sidecar-reap.test.ts:142,152` prove a SIGTERM-ignoring child dies. |

## Bridge events — broadcast, and the "intentional" note

The decision is in `src/bridge/server/events.ts:56-57`: one `private readonly subscribers = new Set<Subscriber>();`
and no label on a subscriber. `emit()` at `:99-115` builds one frame and loops `for (const subscriber of
this.subscribers)`; there is no target parameter. The contract says so twice:
`src/bridge/server/types.ts:46-47` "Push an event to every connected page. / emit(event: string, data:
unknown): void", and `src/plugins/define.ts:11-13` "Push a server-sent event to every connected page. /
emit(event: string, data: unknown): void". `src/bridge/server.ts:45-46` builds one shared `ctx` for all
pages. `Events.stream(port, cors?)` at `src/bridge/server/events.ts:118` takes no label either. **A
per-window broadcast does not exist as an option**; the only per-page datum is `ctx.pageId` /
`ctx.window` (`src/plugins/define.ts:22,29`), which is a caller hint, not an emit route. "Intentional" is
a design note, not an absence: `docs/reviews/hunt-21/13-shell-chrome.md:63` says events are app-wide by
design, while `docs/reviews/hunt-20/19-security.md:27` proposes per-label filtering as a possible future
fix. The review is right that this is not currently a defect, and right that apps must keep
window-private data out of event payloads.

## Reliability judgement

All five "already fixed" claims are genuinely implemented in the current tree, with live call sites and
tests behind them, so this part of the review did re-read code rather than recycle stale reports, and its
other findings deserve consideration. Its one clear error in this lane is the wording of test gap 1:
the shell suite does contain a SIGTERM-ignoring child, though not through `shell.kill()`. Finding 7 is
real but low-impact — an ever-growing map of metadata strings, not retained buffers or handles — and the
review's "ever-growing map and response payload" phrasing is accurate while its priority ordering gives
no hint that the rows are small. The broadcast note is correctly described as intentional, but the
review should say that no per-window emit option exists; calling it a design note without naming the
absence leaves the reader unsure whether targeting is possible.
