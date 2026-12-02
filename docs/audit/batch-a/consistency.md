# The batch as a whole — `1b626a0`

252 files, +11369/−1640, one squash on top of tag `v0.2.32`. This lane audits the **product the batch
ships**, not any single mechanism; four sibling lanes own the mechanisms.

The brief named `docs/audit/batch-a/BRIEF.md`. **It does not exist** — neither `docs/audit/` nor any
`batch-a` directory is in the tree. Audited against the commit and the task text instead.

Headline: one silently inert config key, one cross-window leak the batch was written to close, one
unannounced breaking change to every digest-only updater, one silent loss of persisted file grants,
four docs pages that now state the opposite of the code, and a changelog recording four of roughly
forty user-visible changes.

---

## 0. Findings, ranked

| # | Finding | Severity | Anchor |
| --- | --- | --- | --- |
| A | `sidecar.envPassthrough` is validated, typed, tested — and never reaches the runtime. The key is inert. | **high (silent)** | `src/runtime.ts:83` |
| B | `download:finished`/`failed`/`progress` are scoped from a **ctx cached by the last command**, not the request that caused the download — every window still receives (and can steal) another window's download events | **high** | `src/plugins/downloads.ts:50,94,101,118` |
| C | Any app doing digest-only updates **stops updating on upgrade**, with no migration and no changelog line. Scope: opt-in — an app with no `updater` section is unaffected, and no template ships one | **high** | `src/plugins/updater-signature.ts:106-116` |
| D | Per-app `scope.json` is a **one-way move**: grants persisted under the old shared root are silently abandoned | **high** | `src/runtime-plugins.ts:53` |
| E | `updater.config` does not report `allowUnsigned`, so a page cannot tell the user why `check` refuses | medium | `src/plugins/updater.ts:68` |
| F | Sidecar guide says "the event has no stream field"; the batch adds one | medium (docs) | `guides/sidecar/page.mdx:49` |
| G | Config reference has **no `sidecar` section** and no `envPassthrough` on `shell`/`pty` — three new keys undocumented | medium (docs) | `reference/config/page.mdx` |
| H | `too-many-requests` (429) absent from the errors reference and from `SKILL.md`'s failure-code list | medium (docs) | `reference/errors/page.mdx:17` |
| I | `crust package --format <foreign>` is now a usage error, but the formats guide and `SKILL.md` still document it as working | medium (docs) | `guides/package-formats/page.mdx:5` |
| J | Database guide's `query`/`get` rows do not say they are read-only by statement; an app that wrote through them breaks | medium (docs) | `guides/database/page.mdx:29` |
| K | `CHANGELOG` has no entry for the batch | medium (docs) | `CHANGELOG.md:7` |
| L | `window:manage` is a new required grant for cross-window commands; undocumented in the window guide and permissions | medium (docs) | `guides/window/page.mdx:46` |
| M | `ctx.owner` is new and undocumented | low | `bridge/server/event-scope.ts:13` |
| N | `SCOPE_FILE` refusal for page commands untested across the per-app move | low | `fs-scope.ts:79` |

---

## 1. Complement defaults — safe alone, unsafe (or broken) together

Each row: **what a fresh template app gets** / **what an existing app gets on upgrade** / **the pair**.

### 1.1 Capabilities allow-all **beside** a mandatory updater key

- Template app: `security.capabilities: [{ name: "app", actions: ["app:greet"] }]` and
  `grants: { main: ["app"] }` — deny-by-default from the first run. Verified in all six templates
  (`templates/{default,next,react,solid,svelte,vue}/crust.config.ts:13-14`).
- Existing app: absent `capabilities` still allows **every** command (`capabilities.ts:8-10,46-51`).
  Unchanged by this batch, and that is the intent.
- The pair: the updater now refuses `check`/`download` without `updater.pubkey`, but the capability
  table still lets a page call `updater:*` freely. So the **only** thing standing between a page and
  an update path is the config key, not a grant. Worse: a template app that later adds
  `updater: {}` gets a plugin whose every call refuses, and its narrow `["app:greet"]` grant means the
  author must also add `updater:*` — two independent changes for one feature, and the refusal names
  only the first. Not a vulnerability; a **half-safe pair that produces a dead feature**.

### 1.2 Minimal child environment **beside** tools that expect a normal shell

- Fresh and existing apps alike: `childEnv()` now builds from ten base variables
  (`PATH HOME TMPDIR TMP TEMP LANG LC_ALL SHELL USER SystemRoot`, `child-env.ts:23-34`) plus the
  overlay and `envPassthrough`. Everything else — `SSH_AUTH_SOCK`, `DISPLAY`, `XDG_*`, `HTTP_PROXY`,
  `JAVA_HOME`, `NODE_ENV`, `GIT_*`, `npm_config_*` — is dropped.
- The pair: **`shell.allow` (unchanged) plus the new environment (changed)**. An app that allowlists
  `/opt/homebrew/bin/git` and ran fine last release now runs git with no `GIT_*` and no
  `SSH_AUTH_SOCK`; `shell.allow` was the security decision and it did not change, but the behaviour
  did. The route out exists (`shell.envPassthrough`) but is **not discoverable**: it appears in no
  guide and no config-reference row (finding G). An app that shipped before this batch cannot find it.
- `HOME` does cross, so the worst case (`git commit` fails) is recoverable; `SSH_AUTH_SOCK` does not.

### 1.3 `sidecar.envPassthrough` — **validated, typed, tested, and inert**

- `SidecarConfig` is declared (`config/types-extra.ts:18-24`), validated
  (`validate-sidecar.ts`), re-exported, and given a factory (`runtime-plugin-options.ts:19`).
- `runtime.ts:83-91` — the **only** production caller of `nativePlugins` — passes
  `shell, updater, fs, app, pty, preview, browser`. It does **not** pass `sidecar`.
- The only test that exercises it (`runtime-plugins-env.test.ts:50-53`) calls `nativePlugins`
  directly with `sidecar: { envPassthrough: [VAR] }`, bypassing `runtime.ts`. So the suite is green
  and no app can ever use the key.
- Severity **high** because it is silent: a config that says `sidecar.envPassthrough: ["API_TOKEN"]`
  validates, starts, and the sidecar never sees the variable. This is a **new-this-batch key with no
  working path**, and it is the batch's clearest defect.

### 1.4 Per-app `scope.json` **beside** grants persisted under the old root

- Fresh app: `scope.json` lands in `defaultStateRoot(app.id)` (`runtime-plugins.ts:53`,
  `fs-scope.ts:84`). Correct and private.
- Existing app: the previous build wrote grants to the **shared** `…/crust/scope.json`. Nothing reads
  that file now. Any grant a user accepted through `fs.scopeAllow` (with the host's `grants: "page"`
  opt-in) is **silently gone** on upgrade — no warning, no migration, no log line.
- Contrast: the stronghold vault got exactly this treatment and was made **diagnosable**
  (`stronghold-legacy.ts` writes one `warn` naming both paths). The fs scope got the same silent
  move with **no equivalent**. That asymmetry is the finding.
- Also unverified: `fs-scope.ts:79` refuses page commands that address the store's canonical path, but
  no test covers that refusal session across the per-app root move.

### 1.5 Database 0600 + read-only `query`/`get` **beside** apps that wrote through them

- Fresh app: files created `0600`, existing loose files tightened on open
  (`database-name.ts`), and `query`/`get` refuse a statement SQLite does not classify as read-only
  (`database-readonly.ts`). Both correct.
- Existing app: two changes at once. (a) A `SELECT`-looking statement that writes — `INSERT …
  RETURNING`, a writing CTE — now answers `sql-error` from `query` where it used to apply the change.
  (b) Any read-only open no longer creates the file (good) but a **readonly open of a missing file is
  an error**, which the guide states (`guides/database:63`) and the code means.
- The pair that bites: an app whose data-migration ran through `query` because the author assumed
  "query = SELECT only". That app's migration now silently does nothing and reports success-shaped
  rows. The failure is a **refusal**, not a silent skip, so it is recoverable — but only if the author
  reads the guide, which does not mention the rule (finding J).

### 1.6 Scoped events **beside** apps that relied on broadcast

- `shell-output` and `sidecar-stdout` are now bound to the window whose credential spawned the process.
  An app with a single window is unaffected. An app with a dock/second window that mirrored progress
  now sees nothing there.
- `download:*` is **broken in the other direction** — see finding B. `download:started` uses the
  request's own `ctx` and is scoped correctly (`downloads.ts:149`). The other three do not: the plugin
  caches `context = ctx` on every command (`:111,125,155,180,186`) and the native delegate — which
  fires seconds later, from WebKit's own thread — emits `finished`, `failed` and `progress` from that
  **last** stored ctx (`:94,101,118`). A download started in window A while window B calls `list()`
  now has its `finished` event scoped to **B**, and A never hears it. So the batch's "private events
  scoped to the window that caused them" holds for shell and sidecar (which capture `ctx` at spawn)
  and fails for downloads, where the ctx is captured at the last unrelated command. That is the exact
  leak this batch set out to close, still present inside the fix.

---

## 2. Every new refusal, and its route out

| Refusal | New? | Can a working app hit it | Route out |
| --- | --- | --- | --- |
| `too-many-requests` (429) — `bridge invoke admission: per-token limit 32, bridge-wide 48; no slot within 40ms` | **new** (`concurrency.ts`) | Only under ≥32 concurrent invokes on one token. A thumbnail grid of 20 is fine; a 50-file batch is not. | Wait and retry. 40 ms is the whole budget; a caller that bursts 50 must serialise or retry. **No `Retry-After`, no queue depth, undocumented** → finding H. |
| `invalid-arguments` + `requires: "updater.pubkey"` on `check`/`download` | **new** (`updater-signature.ts:110`) | **Yes** — every existing app with an `updater` section and no `pubkey`. | Set `updater.pubkey`, or `updater.allowUnsigned: true`. Both are config-only and neither is in the changelog → finding C. |
| `forbidden` — `window.<cmd> targets window "X" … grant window:manage` | **new** (`window-target.ts`) | Only apps with a non-empty `capabilities` table that target a foreign label. Template apps hold `["app:greet"]` and would hit it on any cross-window call. | Add `window:manage` to the caller's capability. Named in the message, **absent from the window guide and permissions page** → finding L. |
| `outside-scope` — fs store (`scope.json`) addressed by a page | new wording | No: a page must be trying to touch the store. | None needed; it is the boundary. |
| `sql-error` — `database.query`/`get` on a writing statement | **new** by-effect (`database-readonly.ts`) | **Yes** — any app that ran a writing CTE or `INSERT … RETURNING` through `query`. | Use `database.exec`. The message says so. Guide does not → finding J. |
| `bad-request` — `network.setRules` over 256 rules or 1 MiB aggregate | **new** (`network-types.ts:36-37`) | No realistic app; 256 rules is generous. | Trim the list. Message names the limit. Good. |
| `invalid-archive` — entry past the inflation budget, symlink cycle, absolute/backslash/`..` entry | **new** (`updater-inflate.ts`, `updater-slip.ts`) | Only a malformed or hostile archive. | Rebuild the archive. Message names the entry. Good. |
| `hash-mismatch` — tree digest now covers type and mode | **new coverage** (`updater-digest.ts:43-59`) | **Possibly** — an artifact whose mode changed between download and install (e.g. a packaging step that chmods) now fails a check that used to pass. | Re-download. This is the intended tightening, but it is a behaviour change with no changelog line. |
| config error — `envPassthrough` naming `CRUST_BRIDGE_TOKEN` / `CRUST_DEV_FILE` / guard token | **new** (`validate-env-passthrough.ts`) | Only a mistaken config. | Remove the name. Named clearly. Good. |
| usage error — `crust package --format <foreign>` | **new** (`cli/package/format.ts:35-45`) | **Yes** — anyone cross-building, and anyone reading the current docs. | Build on the target host. **Docs still say it works** → finding I. |
| `unsupported-platform` on `updater.install`/`relaunch` off macOS | not new | unchanged | unchanged. |

The two refusals with **no documented route out** are the updater key (C) and `window:manage` (L). The
429 has a route (`retry`) but no documentation and no server-side signal telling the caller when.

---

## 3. Silent on-disk migrations

| Thing | What changed | Existing install |
| --- | --- | --- |
| **Stronghold vault** | Fields now sealed with the entry id as AES-GCM AAD; file version stays `1`; `open` re-seals in place under the file lock (`stronghold-binding.ts:bindStore`). | **Upgrades safely.** Legacy entries decrypt without AAD, are re-sealed with it, and the file is rewritten atomically. Old builds still read the result (version unchanged). A legacy *copied* ciphertext cannot be detected — stated honestly in the code comment. This one is done right. |
| **fs `scope.json` root** | Moved from shared `…/crust/` to `…/<app.id>/`. | **Loses every persisted grant, silently.** No migration, no warning — unlike stronghold. Finding D. |
| **Tree digest** | Now hashes entry type and mode (`updater-digest.ts:43-59`). | In-memory receipt per run, so no persisted state to migrate. But an artifact whose modes changed mid-run now fails where it used to pass. |
| **Windows keychain target** | Components now escape backslashes before joining (`49_keychain_target.c`). | **Old entries keep working when neither name contains a backslash** (test asserts the exact old target, `keychain-legacy.test.ts:118-133`, and read/delete of a pre-change credential). Only a name containing `\` produces a different target — and such a name was **refused** before, so no stored credential exists under the new target for it. **Correct and lossless.** |
| **Database file mode** | `0600` on create and on open. | Tightens in place; no data change. Read-only opens no longer create or chmod. Safe. |
| **Downloads directory / partials** | Cancelled and failed partials deleted; settled rows capped at 64. | In-memory rows only. Completed files never touched. Safe. |

---

## 4. Docs truth — where a reader now follows the code wrongly

`site/public/SKILL.md` and `SKILL.md` are byte-identical; both are wrong the same way. The batch
touched **no** file under `site/`, no `SKILL.md`, and no `CHANGELOG` — so every entry below is a page
that was true before the batch and is false after it.

1. **`guides/sidecar/page.mdx:49`** — "the event has no stream field, so distinguish by content or by
   the order the program writes." The batch **adds** `stream: "stdout" | "stderr"`
   (`sidecar-types.ts:95-101`). A reader following this now writes the fragile workaround the change
   removed. Also the `sidecar-stdout` row at `:46` still lists `{ id, name, text }`.
2. **`reference/config/page.mdx`** — no `## sidecar` section at all, and no `envPassthrough` row on
   `shell` (`:146-153`) or `pty` (`:166`). Three new keys, zero documentation. This is what makes
   finding A undetectable and 1.2 unrecoverable.
3. **`reference/config/page.mdx:155-164`** — the updater table omits `allowUnsigned`. The text says a
   pinned key makes a signature mandatory, which is now only half the rule: with **no** key,
   `check`/`download` refuse too.
4. **`reference/errors/page.mdx:17`** — the code table has no `too-many-requests` / 429 row.
   `SKILL.md:604-606` lists the bridge vocabulary and also omits it.
5. **`guides/package-formats/page.mdx:5`** — "`--format` is repeatable, defaults to `dmg`" and the
   whole page describes building `appimage`/`nsis`. `parseFormats` now returns a **usage error** for
   any format that is not the host's own (`cli/package/format.ts:35-45`). A macOS reader is told to
   run `--format appimage` and gets an error. "defaults to `dmg`" is also wrong: it defaults to the
   **host's** format.
6. **`guides/database/page.mdx:29-30`** — `query` and `get` are documented as ordinary read
   commands. They are now gated on SQLite's read-only statement bit. The `readonly` section (`:59`)
   mistakenly looks like the same topic, so a reader is likely to read past it.
7. **`guides/window/page.mdx:46-51`** — the command table lists `close`, `focus`, `setTitle`,
   `setSize` with a `label`, with no hint that targeting a label that is not your own now needs
   `window:manage`. `guides/permissions/page.mdx` never mentions `window:manage` either, and
   `SKILL.md:600` still advises `window:*` for `capture`, which happens to still work because `*`
   covers `manage` — masking the change for anyone who follows SKILL.
8. **`reference/api-updater/page.mdx:11`** — `config` is documented as
   `{ endpoint, pubkey, autoCheck, allowFileUrl }`. Still accurate; but since `allowUnsigned` is
   absent from the report, a page has no way to render "updates are off because no key is pinned".
9. **`SKILL.md:130`** — the "narrow a plugin's reach" line lists `fs.scope`, `shell.allow`,
   `shell.cwdRoot`, `updater.pubkey`, `updater.endpoint`. It does not list `updater.allowUnsigned`,
   nor that `updater.pubkey` is now **required** rather than recommended.
10. **`reference/api-fs/page.mdx:62`** — "`shell-output` carries `{ id, stream, line }`". Correct, and
    unchanged. But nothing anywhere says the event is now **window-scoped**, so a two-window app
    debugging a missing event has no pointer.

Not wrong, worth noting: the `fs` guide (`:24`) still says `remove`/`rename` "checks both ends against
the scope", which remains true; the batch's link-entry behaviour is an extra guarantee, not a
contradiction.

---

## 5. The "changed" list a user must read

From the diff, the behaviour a shipped app can notice. None of this is in `CHANGELOG.md`.

**Breaking, silent:**
- `updater.check` / `updater.download` refuse unless `updater.pubkey` is pinned or
  `updater.allowUnsigned: true` is set. **Every digest-only updater stops updating.**
- A spawned shell, sidecar and terminal now get a **ten-variable environment**. Anything else the
  runtime had (`SSH_AUTH_SOCK`, `GIT_*`, `DISPLAY`, `XDG_*`, proxy vars, `JAVA_HOME`) is gone unless
  named in `shell.envPassthrough` / `pty.envPassthrough` — and `sidecar.envPassthrough` does nothing.
- `database.query` and `database.get` refuse any statement SQLite does not call read-only.
- `crust package --format <other-platform>` is a usage error; the default is the host's own format.
- `window.close/focus/setTitle/setSize/…` on a label that is not the caller's now needs
  `window:manage` (only matters once `security.capabilities` is non-empty).
- Persisted `fs` scope grants are gone after upgrade.

**Breaking, intended:**
- `shell-output`, `sidecar-stdout`/`sidecar-exit`, and `download:*` are scoped to the window that
  caused them. A second window that mirrored them now sees nothing.
- `childEnv` never passes the bridge token, dev handshake path or crash-guard token, and a config that
  names one is a launch error.

**Additive:**
- `sidecar-stdout` gains `stream`.
- `ctx.owner` is the credential-bound window label, next to the page-supplied `ctx.window` hint.
- `updater.allowUnsigned`, `shell.envPassthrough`, `pty.envPassthrough`, `sidecar.envPassthrough`
  (inert), and the `sidecar` config root.
- `too-many-requests` / 429.
- Database files are `0600`; stronghold vaults gain entry-bound ciphertext with a transparent in-place
  upgrade; the tree digest covers type and mode; network rule sets are capped at 256 / 1 MiB.

---

## 6. What this lane did not cover

- Individual mechanism correctness — the four sibling lanes own bridge, native, process, storage.
- A gate run. Every claim above is read from the tree at `1b626a0`; the one fix I would insist on
  before shipping is **A**, and it needs a test that goes through `runtime.ts`, not `nativePlugins`.
