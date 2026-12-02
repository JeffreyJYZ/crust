# Verify — PTY environment and download restatements (34, 35, 36)

Tree: main at `eef278f`. Method: source reading plus existing tests only; no app launch, GUI, e2e,
process spawn, commit or push. Findings 34/35 touch files another lane owns, so they are read-only.

Verdict table: finding | verdict | severity (mine) | decisive file:line | one-line reason

| 36 | confirmed but overstated | Low | `src/plugins/pty.ts:110`, `src/platform/windows/pty-conpty.ts:66`, `src/platform/windows/shim/65_pty_open.c:153-155` | Raw `process.env` really reaches `CreateProcessW`, but dev-only, grant-gated, and `pty:open` already gives an interactive shell. |
| 34 | confirmed but overstated | Medium | `src/platform/darwin/shim/downloads/api.c:70`, `src/platform/darwin/shim/downloads/delegate.c:54-56` | Same slot accounting as finding 12; decrement-before-slot adds no new mechanism; High is overstated. |
| 35 | confirmed | Low | `src/plugins/downloads.ts:82-84`, `src/platform/darwin/shim/downloads/api.c:36-44` | Guard bug is finding 26; the retryable-installer detail is true in C and already C-tested. |

## 36 — PTY inherits the development handshake environment

**What the code does.** `pty.open` builds the child environment inline:
`src/plugins/pty.ts:105-112` — `term = pty.open({ shell: host, cols: parsed.cols, rows: parsed.rows,
cwd: homeDir(), env: { ...process.env, TERM: "xterm-256color" } as Record<string, string>,
onData: ... })`. There is no `childEnv()` call. `childEnv()` copies `process.env`, applies an overlay
and deletes only `BRIDGE_TOKEN_VAR` (`src/plugins/child-env.ts:15-18`); even that narrow scrub is
skipped here.

Windows hand-off: `environmentBlock()` filters names containing `=` or NUL, sorts case-insensitively
by UTF-16 code unit and emits `KEY=VALUE\0…\0\0` (`src/platform/windows/pty-conpty.ts:44-57`);
`openTerminal()` passes that block as the fourth argument to `shim_pty_open`
(`src/platform/windows/pty-conpty.ts:59-70`). The C signature takes the block directly
(`src/platform/windows/shim/65_pty_open.c:25-26`, `const shim_wchar *env`), and the comment at
`65_pty_open.c:151-152` says "`env` is a complete, double-NUL UTF-16 environment block built by the
adapter (including TERM). Passing 0 here inherited the host's environment and dropped every plugin
override." The hand-off is `CreateProcessW(0, command, 0, 0, 0, SHIM_PTY_EXTENDED |
SHIM_PTY_UNICODE_ENV, (void *)env, working, &startup, &info)` (`65_pty_open.c:153-155`). So every
runtime variable reaches the terminal shell unchanged. POSIX does the same: `Bun.spawn({ …
env: request.env, terminal: term })` (`src/plugins/pty-posix.ts:20-25`), so the mechanism is not
Windows-only even though the finding names ConPTY.

What is in that environment, in dev only: `publishDevHandshake()` writes
`{ url, token, tokens }` — one token per configured label — to a file outside the project root with
mode 0600, then sets `process.env.CRUST_DEV_FILE = handshake`, `CRUST_BRIDGE_URL` and
`CRUST_BRIDGE_TOKEN` (`src/runtime-host.ts:81-103`). The file is published only when
`runConfig.dev?.url` is set (`src/runtime.ts:137-145`), so a built app never has it. Thus a PTY child
inherits both the default window's token directly and the path to all window tokens; the 0600 mode
does not stop a shell running as the same user.

**What that means (reachability and severity).** The plugin exists only when the host declares a
`pty` section (`src/runtime-feature-plugins.ts:39-45`), the Windows backend is attached only for
`win32` (lines 41-42; otherwise `src/plugins/pty.ts:91` returns `windowsRefusal()`), and a page needs
the `pty:open` action (`site/public/SKILL.md:180-183`), enforced per token-bound label with
deny-by-default when capabilities are configured (`src/bridge/server/capabilities.ts:8-11,100-103`).
An app with no capability list stays allow-all (`capabilities.ts:45-51,83-84`), so there the grant is
automatic. This is the same shape as finding 33 — dev-only and grant-gated — which the sibling
verdict already downgraded to Medium (`verify-bridge.md:11`). Here the downgrade goes further:
`pty:open` is itself an unconstrained login shell, and the page drives it with `pty.write`
(`src/plugins/pty.ts:146-157`). Tests type `stty size`, `echo marker-$((6*7))\n` and `exit 3`
(`src/plugins/pty.test.ts:56-96`) — proof that the grant already includes arbitrary local command
execution. Reading `%CRUST_DEV_FILE%` and `type`-ing it adds no new authority for that page; the
cross-window tokens merely duplicate what its shell can do as the OS user. High is overstated: Low.

**Smallest correct fix.** Change `src/plugins/pty.ts:110` to `env: childEnv({ TERM: "xterm-256color" })`,
and extend `childEnv()` (`src/plugins/child-env.ts:15-18`) to delete `CRUST_DEV_FILE` as well — both
spawn paths then need the same deletion, exactly as finding 11 asks (`verify-process.md:71`). A
minimal environment allowlist would be stronger but is a separate policy change.

**Test needed.** Yes. `src/platform/windows/pty-env-block.test.ts:9-29` pins only byte shape, and
`src/plugins/child-env.test.ts:28-40` pins only bridge-token removal; no test asserts that a PTY
child lacks `CRUST_BRIDGE_TOKEN` or `CRUST_DEV_FILE`. Add one against the fake backend in
`src/plugins/pty-lifecycle.test.ts`, checking the captured `request.env`.

## 34 — pending-plus-active slot overflow versus finding 12

**What the code does.** There are 32 slots (`src/platform/darwin/shim/downloads/prelude.c:20,29-30`),
and `dl_free_slot()` returns the first slot whose `dl_downloads[i]` is empty, else -1
(`prelude.c:102-106`). `dl_start` gates only on pending starts:
`if (!web || !dl_delegate || dl_started_count >= DL_SLOTS) return 0;` (`api.c:67-70`), then
mints a token, takes a start block and increments the counter (`api.c:82-88`). The completion is
where the finding's ordering detail is real:
`dl_start_block_done(token); if (dl_started_count > 0) dl_started_count--; slot = dl_free_slot();
if (slot < 0) return;` (`src/platform/darwin/shim/downloads/delegate.c:53-56`), before
`setDelegate:` and the two slot writes at `delegate.c:57-60`. So with 32 active downloads and no
pending starts, the count is 0 and a 33rd `dl_start` is accepted; its completion decrements the
count, finds no slot and returns without tracking the download, while JS already recorded a
successful start (`src/platform/darwin/downloads.ts:151-155`, `src/plugins/downloads.ts:132-148`).

**What that means.** The mechanism, the precondition and the consequence are exactly finding 12,
already confirmed at Medium in `verify-process.md:12,74-89`: the pending count and the active-slot
count are separate budgets. The "decrement before allocating" detail is extra C precision, but it
does not change reachability or impact — decrementing after the failed allocation would leave the
counter stuck instead of merely untracked, and both still allow the 33rd start. 34 therefore adds no
mechanism 12 missed, and its High repeats the overstatement; Medium, as in 12.

**Smallest correct fix.** Reject in `dl_start` when `dl_free_slot() < 0`, so WebKit never accepts a
start that has nowhere to land. Separately, the no-slot path in `dl_start_done` should cancel the
download and report a failure to JS instead of returning silently.

**Test needed.** Yes — none exists. `src/platform/darwin/downloads-ownership.test.ts:25-51` covers
out-of-order completions with two downloads, not 32 filled slots plus a 33rd start; a C probe must
fill all slots and assert the refusal. Already requested in `verify-process.md:88-89`.

## 35 — install flag versus finding 26

**What the code does.** `install()` is `if (installed || !native) return; installed = true;
native.install(directory, …)` (`src/plugins/downloads.ts:81-84`), with no catch and no reset, so a
throw wedges every later command. That is finding 26 verbatim (`verify-process.md:16,135-146`) and
needs no restatement.

**Does the new detail hold?** Yes. The macOS installer is written to be retryable after a partial
class build: on each failed `class_addMethod` it calls `objc_disposeClassPair(cls); return 0;`
(`src/platform/darwin/shim/downloads/api.c:39-55`), with the comment "A half-built class must be
disposed before returning: the cache stays empty so a retry can build it again, instead of being
wedged forever by the first failed selector" (`api.c:36-38`). `dl_delegate_class` is assigned only
after `objc_registerClassPair` succeeds (`api.c:56-57`), so a retry re-enters class construction —
except for an alloc/init failure after registration (`api.c:59-63`), where only the delegate creation
is retried. The adapter turns a zero return into a throw
(`src/platform/darwin/downloads.ts:138-145`). The retryable behaviour is directly tested:
`fail_add = 1; if (dl_install((void *)7) != 0) …; if (dl_install((void *)7) != 1) …`
(`src/platform/darwin/downloads-ownership.test.ts:54-66`, named "dl_install disposes the half-built
class and a retry succeeds"). So the detail is true, and the TS guard does defeat it; it does not
add a second defect beyond 26, hence Low, matching 26.

**Smallest correct fix.** Assign `installed = true` only after `native.install(...)` returns (or
reset it in a catch), `src/plugins/downloads.ts:82-84` — the fix already proposed for 26.

**Test needed.** Yes: a fake adapter whose first `install` throws and second succeeds. The current
fake always succeeds (`src/plugins/downloads-fake.ts:36`) and `src/plugins/downloads.test.ts:28-41`
never exercises the failure. The C-side retry is already covered above.
