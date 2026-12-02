# Security review findings — wave 4 (incoming, unverified)

Provenance: pasted into the session by the owner on 2026-12-01, after `0.2.32` shipped the wave-3
fixes. Reproduced as received, including its own retraction of finding 7, its two severity
corrections (finding 1 high → medium, finding 7 withdrawn) and its numbering gap (no finding 30).
Nothing here has been checked against the tree yet.

## Additional confirmed findings in the current source

1. High — bridge-token disclosure through relative window creation. The three native adapters still choose a base URL from an existing window without verifying that it belongs to the app's bridge. window.create attaches a document token before the adapter resolves the relative URL. A foreign-origin window can therefore become the base, causing the next relative child URL to carry the token to that foreign server. This is present in the current macOS, Windows and Linux adapter implementations.
   macOS adapter · Windows adapter · Linux adapter · URL composition
2. Medium — unbounded sidecar output. streamText() forwards every decoded chunk, and sidecar-control.ts emits each chunk without a byte, line or rate limit. A declared sidecar that produces continuous output can flood the bridge and its listeners. The shell plugin has a bounded output ring; the sidecar plugin does not.
   Sidecar process · Sidecar control
3. Low — sidecar stderr is indistinguishable from stdout. Both streams are sent through the same callback and emitted as sidecar-stdout, with no stream field. This is documented behaviour, but it is an API limitation that can cause consumers to treat errors as normal output.
   Sidecar event types
4. Low — sidecars do not receive an explicit working directory. The spawn call supplies the environment but not cwd, despite the spawner supporting it. A sidecar that expects resources relative to its executable can work in development and fail in a packaged app whose process working directory differs.
   Sidecar control · Sidecar process

These are source-level findings. I have not claimed that I executed the native exploit on all three operating systems.

## Packaging and native-extension audit

I also checked the packaging implementation against its tests. Two further defects survive in the current branch:

5. Medium — package formats are not restricted to the host platform. parseFormats() accepts every format on every operating system. The build artifact lookup is host-specific, but the package builders do not verify the binary's target. For example, macOS can pass its Mach-O executable to the AppImage builder, which only checks that the input is a file. If appimagetool is installed, this can produce an AppImage containing an executable Linux cannot run. Linux and Windows also default to the macOS-only disk image format and fail later rather than rejecting the request at argument validation.
   Format parsing · Package options · AppImage builder
6. Medium — native-extension binding generation can choose the wrong library filename. The compiler names output from the source filename (clock.zig → clock.dylib or clock.so; clock.rs → libclock.dylib or libclock.so). The binding generator defaults to the extension name (zigclock.dylib, rustclock.dylib). The example build script calls both without passing the actual compiled filename, so the generated modules can attempt to load files that do not exist. The current tests check each half independently, but do not verify that the generated module loads the compiler's output.
   Compiler naming · Binding generator · Example build script

I checked the older packaging report too: its claim that Developer ID signing leaves sidecars ad-hoc is outdated. The current signApp() accepts nested sidecar paths and signs them before the outer bundle. I am not counting that as an open defect.
Current signing implementation · Current sign command

## Security configuration and updater findings

7. High, configuration-dependent — the vanilla scaffold starts with an unrestricted bridge. The default HTML scaffold does not include a crust.config.ts security policy. The bridge explicitly treats an absent or empty security.capabilities list as allow-all, and the runtime registers the filesystem plugin without a scope unless the app configures fs.scope. Consequently, a compromised page in a default vanilla app can reach substantially more native functionality than a developer might expect. This is documented compatibility behaviour, not an accidental bypass of a configured policy. The React, Next, Svelte and Vue templates are safer here: they configure deny-by-default capabilities and grant only the example app command.
   Vanilla template · Capability policy · Filesystem registration
8. High, configuration-dependent — unsigned updater mode does not authenticate the update source. If an app enables the updater without configuring updater.pubkey, updater.download accepts an artifact after comparing its SHA-256 digest with the supplied digest. That proves the bytes match the supplied hash; it does not prove who published them. The page can also supply an HTTPS URL. A compromised page with updater permission can therefore point the updater at an attacker-controlled server and supply both the artifact and its matching hash. Configuring a pinned public key makes the signature mandatory and closes this route.
   Download verification · Updater URL policy · Updater configuration

The distinction matters: the updater is not silently bypassing a configured signature check. The risk is that an app can enable updates without configuring an authenticity key, while the page is allowed to choose the update URL.

9. Medium — clipboard.writeImage is not reachable with a Uint8Array through the ordinary page client. The plugin requires actual PNG bytes, and its unit tests call the handler directly with a Uint8Array. However, the page client sends every ordinary invocation as JSON using JSON.stringify. A typed array is serialised as an object with numeric keys, not as a Uint8Array, so the plugin rejects the request as invalid PNG bytes. The server has a separate binary request route, but the normal invoke client does not select it. clipboard.readImage is different: binary results are explicitly encoded and revived, so the read direction works.
   Page transport · Image command · Server binary route · Result encoding

This is a useful example of why handler unit tests alone are insufficient: the handler accepts the right type, but the actual transport does not deliver that type.

10. Medium — persisted filesystem-scope grants are still shared between apps. The runtime now gives databases, stores and the stronghold a per-app data root, fixing the broader shared-data issue reported in an older audit. However, scopedPlugins() constructs the filesystem scope with only { allow: fs.scope }. It does not pass the app identifier or appRoot, so createFsScope() falls back to defaultStateRoot("crust") for its scope.json.

This matters because fs.scopeRevoke is page-reachable and removes entries from that persisted store. If two apps have host-persisted grants, one app can revoke a matching grant belonging to the other. Static fs.scope entries are not affected; this concerns persisted grants.
Runtime scope construction · Per-app root construction · Scope persistence and revoke

11. Medium, configuration-dependent — child processes inherit host environment secrets. childEnv() removes CRUST_BRIDGE_TOKEN, but otherwise copies the entire process.env. The shell plugin captures child stdout and stderr and returns them to the page. Therefore, if an app allowlists a utility such as printenv and grants the page shell:spawn, that page can read inherited environment variables, potentially including API keys and other secrets. Declared sidecars receive the same inherited environment and stream their output back to the page.

The bridge-token removal is a useful fix, but it is not a general environment-isolation policy. The safer design is an explicit child-environment allowlist, with only the variables each process needs.
Child environment · Shell process creation · Shell environment rules · Sidecar process creation

12. Medium — the native download adapter can lose downloads beyond its 32 active slots. The C shim has 32 download slots, but dl_start() checks only dl_started_count, which tracks requests whose asynchronous start callback has not completed. It does not check whether dl_free_slot() can actually allocate a slot. Once 32 downloads are active, another request can still start; when its completion callback arrives, no slot is available and dl_start_done() returns without assigning the delegate or cancelling that download. The page has already received a successful start response, but the download is no longer tracked correctly.
    Download slot allocation · Start and completion logic · Completion callback

13. Low — download filename reservations accumulate for the process lifetime. The macOS adapter's reserved set is never pruned. It retains every chosen destination, including paths for downloads that later fail or are cancelled. The download-history map is capped at 64 settled records, but this separate set is not. Repeated downloads can therefore grow it indefinitely.
    Destination reservation · Download-history pruning

14. High, if an app relies on per-window confidentiality — the event stream is not capability-scoped. The bridge authenticates each EventSource connection, but then calls events.stream() without passing the token's bound window label. Events.emit() broadcasts every event to every subscriber. As a result, a window with no shell:spawn grant can still receive shell-output events generated by a more privileged window; the same applies to other sensitive event payloads, such as download paths or application-specific data.

This is an architectural limitation rather than an authentication bypass: each page needs a valid document token, but event delivery does not enforce the per-window permissions that invocation enforces. If app-wide events are intentional, the documentation needs to warn developers not to emit sensitive per-window data. Otherwise, event subscriptions need per-window filtering and event-level permissions.
Bridge event route · Global event broadcaster · Plugin event contract · Per-window capability model

15. Medium, permission-model limitation — window commands are authorised by the caller, not constrained by the target. The bridge checks whether the calling window has window:close, window:focus or window:setTitle, but the handlers then accept a label naming any tracked window. There is no target-window grant check. A less-trusted window given one of these actions can therefore operate on a more-trusted window.

This may be intentional for controller windows, but it means per-window capabilities are not equivalent to per-window ownership. The documentation should make that distinction explicit, or the framework should offer a target policy for apps that need isolation.
Window command handlers · Capability enforcement · Window API contract

16. High — closing a window does not revoke its document token. The token ledger has remember() and a 256-token eviction cap, but no operation to revoke a specific token. window.close closes the native window without removing its token from state.labels. The bridge continues accepting that bearer token for both invocation and event-stream access until it is eventually evicted.

This is particularly important on Windows and Linux, where the page can read the token from its URL. A page that copies its token before being closed can continue using the closed window's capabilities. The correct lifecycle is to revoke the document token when its owning webview is destroyed, not to rely on eventual oldest-token eviction.
Token ledger · Token validation · Window close command

17. Medium, filesystem-dependent — the development asset server follows symlinks outside its asset root. assetBody() rejects lexical .. traversal and checks that resolve(root, relative) remains beneath the root. It does not canonicalise the file or its symlink ancestors. A symlink inside public/ pointing outside the project therefore passes the check, and Bun.file() follows it.

This route is deliberately token-free for static assets, and the origin gate allows requests without an Origin header. A local process that discovers the bridge port can consequently retrieve the target through the asset endpoint. The issue is limited to disk-backed assets; embedded build assets do not use this path.
Asset resolution · Token-free asset route · Origin policy

18. High, when the updater processes an untrusted or compromised ZIP — decompression is not actually memory-bounded. readArchive() checks the ZIP central directory's declared uncompressed size against the 512 MiB budget. But dataOf() calls Bun.inflateSync() without an output limit and checks the actual decompressed length only afterwards. An archive can lie about its declared size and expand far beyond the budget before the check runs, potentially exhausting memory and terminating the application.

The comment says the central-directory size bounds decompression, but that size is attacker-controlled metadata. The limit needs to be enforced while inflating, not after the full output has been allocated.
ZIP decompression · Declared-size budget · Download size limit

19. High, when processing a crafted ZIP — mutually recursive symlinks evade the archive-cycle check. assertLinkInside() rejects a symlink that points to its own directory or one of its ancestors. It does not detect cycles involving multiple symlinks. For example:

    Example.app/A/link -> ../B
    Example.app/B/link -> ../A

Both links individually resolve inside the bundle and pass the current checks. assertNoSymlinkParents() does not catch them either, because neither link is an ancestor of another archive entry. The subsequent digestTree() follows symlinks with stat() and recursively traverses directories, so this pair can cause unbounded recursion and crash or exhaust the updater process.

The archive validator needs to resolve the complete symlink graph and reject cycles before extraction or tree hashing.
Symlink validation · Tree hashing · ZIP extraction

20. Medium — updater tree verification omits filesystem metadata. digestTree() hashes directory/file names and the bytes returned by readFile(), but it does not hash permission bits or symlink targets. It uses stat(), which follows symlinks, rather than lstat().

Consequently, a post-download change to a symlink or file mode can leave the tree digest unchanged. This weakens the second integrity check performed before installation: the archive digest still authenticates the original ZIP, but the extracted bundle is not being compared as a faithful representation of that archive. The tree digest should include entry type, mode and symlink target, without following links while enumerating the tree.
Tree digest implementation · Receipt verification

21. Medium — Stronghold does not cryptographically bind a secret value to its key name. Each key name and value is encrypted separately with AES-GCM, but neither ciphertext uses additional authenticated data identifying the entry. get() looks up the HMAC-derived entry ID and decrypts the value without decrypting and checking the stored name.

Someone who can modify the vault file can swap two valid encrypted values between entries. Both GCM tags remain valid, so the vault can return a different secret under a requested key without reporting corruption. This is a local-file-tampering threat, not a remote password-recovery attack. Bind each value's encryption to its entry ID using AES-GCM additional authenticated data, and verify the decrypted name against the requested key.
Stronghold encryption · Stronghold write and lookup

Correction to finding 7: I was wrong about the vanilla scaffold. I have now read all six generated crust.config.ts files, including templates/default/crust.config.ts. They all configure deny-by-default capabilities and grant only app:greet. The default scaffold is not unrestricted. I retract that finding.

The underlying bridge behaviour remains: an app that omits security.capabilities gets allow-all for backwards compatibility. But Crust's generated templates correctly opt into the restrictive policy.
Default scaffold configuration · Template security tests

22. Medium — process cleanup covers direct children, not their descendants. trackChild() records and signals the PID returned by Bun.spawn. The shell and sidecar plugins do not create or track an operating-system process group or Windows Job Object. If an allowlisted command or sidecar starts another process and then exits, the descendant can survive the direct child's termination and the app's shutdown. The current reaper fixes orphaned direct children, but it does not guarantee that the whole process tree is gone.

This matters for commands such as package managers, build tools and sidecars that launch workers. A robust solution needs process-tree ownership: process groups on POSIX and Job Objects on Windows, with descendants terminated on shutdown.
Child reaper · Shell spawn · Sidecar spawn

23. Medium — successful updater downloads can accumulate indefinitely. Every successful updater.download creates a temporary directory and records a receipt. The directory is deliberately retained until updater.install consumes it. But there is no limit on outstanding receipts, no expiry, and no cleanup of unused successful downloads when the app exits. A page with updater permission can repeatedly download valid artifacts without installing them, filling the user's temporary storage.

The fix should cap outstanding downloads and clean abandoned receipts, including their temporary directories, on shutdown.
Download lifecycle · Receipt registry · Temporary directory creation

24. Medium — shell output collection can wait forever after the direct process exits. shell.output() waits for both pipe readers to go quiet. Every incoming chunk resets a 100 ms quiet timer, but there is no maximum drain deadline. If a descendant inherits stdout or stderr and continues writing, the direct child can have exited while shell.output() never resolves.

The sidecar implementation has the related lifecycle problem: its two streamText() readers are not cancelled or released when the tracked child exits. Descendants holding the inherited pipes open can leave those readers running and can continue producing events after sidecar-exit.

A bounded post-exit drain period, followed by explicit reader cancellation, would avoid both problems without discarding ordinary output already in flight.
Shell output wait · Quiet-window implementation · Sidecar stream reader · Sidecar exit handling

25. Medium — SQLite BLOB results are not correctly serialised by the bridge. The binary result encoder and page-side reviver stop at depth 1. That handles a top-level Uint8Array and a byte-valued property directly on the result object, as needed by clipboard.readImage. It does not reach a BLOB inside database.query()'s rows array or database.get()'s row object. Those values are consequently JSON-serialised as numeric-key objects rather than revived as Uint8Arrays.

The depth limit is explicit in both implementations, but it does not account for the database result shape. The encoder needs a safe recursive strategy with cycle/depth/size limits, or the database plugin needs to encode BLOB columns itself.
Result encoder · Page reviver · Database query result

26. Low — a failed native download initialisation permanently disables retries. The downloads plugin sets installed = true before calling native.install(). If native installation throws, the first command fails, but subsequent commands skip installation because the flag remains true. The plugin can then appear initialised while no delegate is installed. Set the flag only after native.install() succeeds.
    Downloads installation state

## Current CI evidence

I checked the actual GitHub Actions run for the audited main commit (eef278f). Run 717 passed on 1 December:

- macOS: type checks, unit tests, packaging verification, standalone build and the windowed end-to-end suites.
- Ubuntu: Linux platform tests, a real GTK window smoke test and an AppImage end-to-end test.
- Windows: Windows platform tests, a real WebView2 window smoke test and NSIS packaging.

This is stronger evidence than source inspection alone. However, the Linux and Windows jobs are platform smoke tests, not full end-to-end coverage equivalent to macOS.

One test-gate weakness remains: CI invokes bun run test, not the existing bun run test:no-skips command. Bun treats skipped tests as successful, so an unapproved new skip could enter the main branch without failing that gate.
Run 717 · CI workflow · Skip checker

27. High — the macOS bridge breaks full-page reloads and subsequent document navigations. The content-world script reads the document token from the URL and immediately removes ?token= with history.replaceState(). The bridge's document handler, however, requires a valid token on every document request and returns 401 when it is absent.

The native navigation.reload() implementation simply calls WKWebView.reload(), and navigation.loadUrl() passes the supplied URL directly to loadRequest:. Neither reattaches a document credential. Therefore, after the initial token has been scrubbed, a reload or a full navigation to another bridge-served document requests a URL without a token and is rejected.

The security goal—keeping the bearer token out of page-visible URL state—is sensible. The implementation needs a reload-safe credential mechanism, such as a secure native navigation hook or a carefully scoped, HttpOnly session credential.
Token scrubbing · Document token requirement · Native reload · Native load URL

28. Low–medium — navigation listeners accumulate across document reloads. NavigationListeners keys each listener by the document token (ctx.pageId). A reload creates a new document token, so the new page registers a second listener. The old listener is not automatically removed when its document unloads. Because all listeners share the same process-wide emit function, each subsequent navigation event can be emitted multiple times, while the old listener entries remain retained.

navigation.stop() removes only the current document's entry. The plugin needs a document-unload cleanup path or a registry that replaces the previous listener for the same window when a new document takes over.
Listener registry · Document token as page identity

29. Low–medium — browser surfaces are only cleaned up lazily when accessed. A surface records its owning window, and SurfaceStore.mine() detects when that window has closed and releases the surface. However, there is no close-event subscription or automatic teardown in the window-close path. If the owner closes and no further browser command runs, the surface remains in the store and its native webview is not explicitly released. This can leave remote content and native resources alive after the host window disappears.
Surface ownership and cleanup · Window close path · Platform owner tracking

Further consequence of finding 28: this is more than duplicate events. If a window is closed and then recreated with the same label, NavigationListeners still considers its old delegate installed. A subsequent navigation.start() adds the new document to the old listener record and skips the adapter's start() call. The new webview therefore has no navigation delegate, so its navigation events are not reported.

The registry needs to be invalidated when a window closes, and listener identity should be tied to the actual native webview generation rather than only the reusable window label.
Navigation listener lifecycle · Window recreation

31. Medium — browser surface ownership breaks when a window label is reused. SurfaceStore records the owner's label, then decides whether the owner still exists by calling windowOpen(label). Labels can be reused after a window closes. If a window is closed and recreated with the same label before the browser surface is accessed, the old surface passes the ownership check and is treated as belonging to the new window.

The result can be an orphaned remote webview that is no longer visible in the new window, while browser.open() refuses to create a replacement with the same surface label. Ownership needs a window-instance identity or generation number, not just a reusable label.
Surface ownership check · Window label reuse

32. Medium — the bridge has no aggregate request-concurrency limit. Each invocation is capped at 2 MiB, including chunked bodies, but the cap is per request. The handler buffers the complete body, parses JSON, and only then checks the caller's capabilities. There is no per-token or global semaphore before that work.

A page can therefore send many simultaneous maximum-sized requests, including requests for commands it is not allowed to invoke. Each request consumes memory and parsing time before returning 403. The individual body limit is good, but it does not prevent aggregate resource exhaustion. A bounded number of in-flight requests per document, plus a global limit, would close this gap.
Request parsing order · Body limit and buffering · Capability gate

33. High, development-mode and process-permission dependent — child processes can recover every window token from the dev handshake file.

I found a gap in the environment-scrubbing fix:

1. publishDevHandshake() writes a JSON file containing a token for every configured window, with restrictive 0600 permissions.
2. It sets CRUST_DEV_FILE in the runtime's environment to the path of that file.
3. childEnv() removes CRUST_BRIDGE_TOKEN, but leaves CRUST_DEV_FILE.
4. Shell and sidecar processes inherit that environment, and their output can be returned to the calling page.

A page granted shell execution with suitable file-reading utilities, or access to a suitable sidecar, can obtain the handshake path, read the file and recover tokens belonging to other windows. Those tokens are accepted by the bridge and carry the authority of their respective windows. This defeats the intended per-window capability separation in development mode.

The file's 0600 permissions do not protect it from a child process running as the same user. The child environment must also remove CRUST_DEV_FILE; better still, dev credentials should not be exposed to page-controlled child processes at all.
Handshake publication · Environment scrubbing · Shell output · Sidecar environment

Severity clarification for finding 1: the leaked credential is a fresh, non-seeding document token, not the process seed. The current window.create implementation correctly checks that the child label is declared and that its grants are a subset of the caller's grants before minting it. A foreign server therefore cannot use the leaked token to mint an arbitrary, more-privileged window token. I am downgrading this from a high-severity authority-escalation concern to a medium-severity credential-disclosure flaw. The cross-origin disclosure and missing final-origin check remain real.

---

# Continuation (2026-12-01, same day): more findings and corrections

Correction to finding 24: the claim that shell.output() can wait forever was incorrect. I have now checked createQuiet() in full: it resolves after 100 ms without output, even if inherited pipes remain open. That is deliberate behaviour to avoid waiting indefinitely for background descendants. I retract the shell half of that finding. The sidecar reader lifecycle is a separate issue and still needs its own verification.

Finding 24, sidecar half confirmed: streamText() reads until EOF and has no cancellation mechanism. The sidecar exit handler clears its kill timer and removes the process from the registry, but it does not cancel either reader. If a descendant inherits a pipe, the reader remains alive and can continue emitting sidecar-stdout after the sidecar has exited. Unlike shell output, sidecar streaming has no bounded line ring or output budget, so a surviving descendant can also generate an unbounded event stream.

34. High — macOS can silently lose downloads after 32 active downloads. I verified the native C callbacks, not just the slot-count check. dl_start() limits the number of pending start callbacks to 32, but dl_start_done() decrements that counter before allocating an active-download slot. Once all 32 slots are occupied, another download can still be accepted by dl_start(). Its completion callback then finds no free slot and returns without assigning the delegate or tracking the download. The TypeScript adapter has already recorded the token and reports the start as successful.

The limit must cover pending starts plus active downloads, or the native layer must reject the start before WebKit accepts it.
Native start guard · Completion callback · Slot accounting

35. Low–medium — failed download-delegate installation cannot be retried. createDownloadsPlugin.install() sets installed = true before calling native.install(). The macOS adapter can throw if it cannot build or install the native delegate. After that first failure, subsequent calls skip installation because the flag remains true, leaving the plugin permanently unusable for that runtime. The native C installer itself was deliberately made retryable after partial class construction, but this TypeScript guard defeats that recovery. Set installed only after the native call succeeds.
Plugin installation guard · Native install failure · Retryable C installer

36. High, in development mode — the PTY bypasses the child-environment token scrub. The shell and sidecar paths use childEnv(), but pty.open() constructs its environment directly from process.env. The Windows ConPTY backend passes that complete environment block to the terminal shell. A page with pty:open can therefore inspect the terminal environment and recover CRUST_DEV_FILE, which points to the development handshake containing all window tokens. The earlier childEnv() fix does not cover this third process-launch path.

The PTY should use the same sanitisation policy as shell and sidecar, and ideally a minimal environment allowlist.
PTY environment construction · Windows environment block · Development handshake

37. Medium — the macOS crash reporter does not restore previous signal handlers. crust_crash_disarm() installs SIG_DFL for all five signals rather than restoring the handlers that were present before crust_crash_arm(). If another runtime component or native library had installed its own handler, disarming Crust's reporter silently removes it. There is also a partial-install failure path: if installing one of the five handlers fails, earlier handlers remain installed even though the record file is closed and cr_fd was never armed.

The installer should save the previous sigaction for each signal, roll back already-installed handlers on failure, and restore the saved actions on disarm.
Crash handler installation · Signal handler implementation

38. Medium — rapid superseding snapshots can misattribute an old image to a new request. The macOS snapshot shim uses four reusable completion blocks. Each block reads its request ID from a shared slot when WebKit eventually calls it. The TypeScript layer allows a new capture to supersede the previous one, but superseding only rejects the old promise; it does not cancel the old WebKit capture.

If five captures are started before the first capture's completion arrives, the fifth reuses the first block's slot. When the first capture eventually completes, its block reads the fifth capture's ID. The current promise can then be resolved with the wrong window's image. The same four-slot reuse pattern exists in the macOS find-in-page shim.

The fix is to give each in-flight native operation immutable callback identity, or refuse new operations while old native callbacks remain outstanding. Rejecting the old JavaScript promise alone does not make its native callback safe to reuse.
Snapshot block slots · Snapshot supersession · Find block slots · Find supersession

The audit has now covered additional native code, process management, the bridge, updater internals, storage, and packaging—not just the TypeScript plugin interfaces.

## Confirmed findings added in this continuation

| Area | Finding | Severity |
| --- | --- | --- |
| Downloads | macOS loses tracking after 32 active downloads | High |
| Downloads | Failed native installation prevents retries | Low–medium |
| PTY | Windows terminal inherits development handshake credentials | High |
| Snapshot / find | Reused native callback slots can misattribute stale results | Medium |
| Crash reporting | Previous signal handlers are not restored; partial installation is not rolled back | Medium |
| Sidecar | Output readers can outlive the process; output is unbounded | Medium |

## Important corrections

I also rechecked several earlier claims against the implementation and corrected them:

- shell.output() has a 100 ms quiet-window settlement mechanism; it does not wait forever.
- The generated application templates use restrictive capabilities by default.
- The current window-creation policy checks child labels and grant subsets; the earlier arbitrary-privilege escalation description was too broad.
- The development environment scrub removes the bridge token, but misses the handshake-file path, and the PTY bypasses that scrub entirely.

The audit is not complete. In particular, I have not yet established exhaustive coverage of every native shim, every platform lifecycle path, every packaging failure path, and every example. I will not describe it as complete until those areas have been examined.

---

# Continuation 3 (native layer, lifecycle, storage)

Additional confirmed finding: stale macOS callbacks can be misidentified. The snapshot and in-page find shims use four reusable native callback blocks. Each block reads its request ID from a mutable slot. If an older WebKit operation completes after that slot has been reused, its callback reports the new request ID. The TypeScript layer rejects callbacks whose IDs do not match the pending request, but that protection fails when an old callback has been made to report the current ID by slot reuse. In that case, an old snapshot or find result can settle a newer request. This is a real lifetime flaw in the four-slot design, not merely a theoretical concern about simultaneous JavaScript promises. The comments assume four supersessions are enough to make older native callbacks irrelevant, but superseding a promise does not cancel its WebKit operation. Affected files: snapshot_ids.c, find_ids.c, snapshot-take.ts, and find.ts.

Additional confirmed finding: concurrent Linux file dialogs can interfere. The Linux dialog adapter has one native GTK dialog slot, but it does not reject or cancel an earlier request when a second request starts. The native shim_dialog_start() releases the existing dialog and replaces it. Meanwhile, the first JavaScript promise continues polling the same global status and result buffers. Depending on timing, the first request can therefore fail with "lost its panel" or receive the second request's selected paths. This is a request-isolation bug: two callers can receive an answer belonging to the other caller. Relevant code: dialog.ts, 83_dialog.c, and 84_dialog_calls.c.

## Two more native-layer issues

- Linux keychain: oversized credentials become undeletable through the adapter. The write path has no 64 KiB limit, but the read path refuses values above 64 KiB. The delete implementation first calls that read path to check whether the credential exists, and returns an error if the read is too large—without attempting deletion. So the adapter can create a credential that its own delete command cannot remove. See 70_keyring.c.
- macOS opener: retained Objective-C strings are not released. op_nsstring() uses alloc/init, which returns an owned object. The path and URL opener paths do not balance that ownership with release. Repeated calls to open or reveal paths can therefore leak native objects. See opener.c.

## Native ownership and cleanup gaps

I also found two related macOS ownership leaks:

- clipboard.write() constructs an NSString using alloc/init but never releases it after passing it to the pasteboard.
- Linux multi-file selection can leak the filename strings for selections beyond the 16 paths the shim stores. The collection loop stops at the storage limit, then frees the list nodes—but not the remaining GLib-allocated strings.

These are lower-severity resource-management defects than the request-confusion and credential issues, but they are reproducible from the current source paths. Relevant files: clipboard.c, 83_dialog.c.

macOS notification lifecycle: another callback-isolation flaw. The notification shim reuses one global completion block and shared completion flags for every authorization request and every delivery request. If a call times out and its operating-system callback arrives during a later call, the old callback can set the later call's flags. The later call may then report the wrong authorization or delivery result. The wait has a 120-second ceiling, so this is not limited to an unusually short timeout. A timeout does not cancel the operating-system request. The same notification code also constructs several owned Objective-C objects with alloc/init and does not release them after use. Repeated notifications can accumulate native allocations. Relevant files: 30_blocks.c, 40_modern.c, 50_deprecated.c, and 10_strings.c.

## Sidecar packaging and shell environment checks

Two further weaknesses emerged:

1. Sidecar symlinks bypass the project-root restriction. The path validator checks the sidecar's lexical path, but the packager uses stat() and copyFile(), both of which follow symlinks. A declared path inside the project can therefore point to a file outside it, which the build then copies into the application. The current sidecar-copy tests do not cover this case. See sidecar-copy.ts and sidecar-locate.ts.
2. The shell environment denylist misses command-launching Git variables. With the host's env: true opt-in, variables such as GIT_SSH_COMMAND, GIT_ASKPASS, and GIT_EDITOR are currently accepted. If the allowlisted program is Git, these can make it launch another executable. That undermines the stated purpose of blocking environment-based execution injection. See shell-env.ts and shell-env.test.ts.

These are conditional on the relevant configuration and usage, but the source-level gaps are present.

## macOS navigation has another repeated-allocation leak

The native shim_webview_load() creates an NSString with alloc/init, passes it to NSURL URLWithString:, and never releases its owned reference. This path is used for URL loads, not just initial startup, so repeated navigation can accumulate retained strings. This is separate from the opener leak: it is in the WebView navigation adapter itself. See webview.c.

## More native resource-lifecycle findings

- macOS navigation URL loads leak two owned objects per successful load. crust_nav_load_url() creates an owned NSString and an owned NSURLRequest, then hands the request to WebKit without releasing either reference. Its early-return paths also leave already-created objects unreleased. See navigation_state.c.
- Linux optional-library failure paths leak handles and become permanently unavailable. Both shim_notify_load() and shim_tray_load() set their state to failed before resolving all symbols. If a symbol is missing, they return without dlclose(); the failed state also prevents another resolution attempt. This is a small per-process leak, but it affects precisely the older or incomplete desktop-library installations the adapters intend to refuse cleanly. See 80_notify.c and 81_tray.c.

## Windows preview and file-dialog edge cases

- Preview resizing can report success when the handler rejects the new rectangle. preview_set_rect() discards the COM SetRect HRESULT, and shim_preview_size() returns success whenever SetWindowPos() succeeds. The host window can therefore resize while the preview handler continues using its previous drawing rectangle. See 54_preview.c and 55_preview_init.c.
- Windows multi-select can silently truncate long paths. shim_dialog_split() builds each combined directory-and-filename path in a fixed 1,024-wide-character buffer, truncating longer paths before converting them to UTF-8. The adapter then accepts the non-empty truncated path as a valid selection. See 48_dialog_paths.c.

Both are functional correctness issues; neither requires an attacker to bypass the application's capability checks.

## Windows WebView2: timed-out COM callbacks can contaminate later window creation

The environment and controller completion handlers are static objects. Each new attempt calls handler_init() on those same objects, resetting their result and completion state. However, a five-second timeout in handler_wait() does not cancel the outstanding WebView2 operation.

That creates a stale-callback path:

1. A controller creation takes longer than five seconds, so the first window creation times out.
2. A second window creation reinitialises the same static controller handler.
3. The first operation's delayed callback arrives and writes its old controller into the reinitialised handler.
4. The second creation can then treat that old controller as the result for its own window.

The same reuse pattern exists for the environment handler after an environment-creation timeout. This is a lifecycle and request-isolation defect, not simply a slow-startup issue. Relevant files: 30_com.c, 32_env.c, and 42_webview.c.

## Windows WebView2: closed windows leak COM objects

The Windows surface table clears its controller and WebView pointers when a window closes, but the native close path does not call COM Release() on either object. CreateCoreWebView2Controller gives the application an owned controller reference, and get_CoreWebView2 gives it an owned WebView reference. Calling the controller's Close() method is not a substitute for releasing those references. The references are also overwritten when the static controller handler is reinitialised for another window. Since an app can repeatedly open and close windows, this is an accumulating native resource leak, despite the limit of eight simultaneously live surfaces. Relevant files: 30_com.c, 34_slots.c, 41_surfaces.c, and 42_webview.c.

## macOS navigation: reload loses the bridge credential

The isolated content-world script deliberately removes ?token= from the document URL using history.replaceState(). The bridge's document route subsequently requires that token on every document request. However, the macOS navigation adapter implements reload() as a direct native WebKit reload; it does not restore the token. Consequently, after the initial document has been scrubbed, reloading it requests the clean URL and receives an unauthorised response. This is a direct conflict between the credential-scrubbing mechanism and the reload implementation. Relevant files: content-world-source.ts, navigation.ts, and handler.ts.

## macOS microphone policy is not fully fail-closed

installWindowMediaCapture() returns immediately when microphone access is not configured, regardless of whether the native permission-denying delegate was successfully installed. If installation fails—for example, because runtime class creation fails—the window is still allowed to start without that delegate. The source itself documents that an unhandled WebKit media request can become a system permission prompt, which can terminate a bundled app lacking the corresponding usage-description entry. The app should refuse to create the window when it cannot establish the deny policy, even when microphone access is disabled. See media-capture.ts, window-create.ts, and media_capture.c.

I also found a smaller failure-path defect: browser_ui.c does not dispose its allocated Objective-C class if either class_addMethod() call fails. That leaves the class name occupied and makes later installation attempts fail permanently.

## macOS window creation is not exception-safe

createNativeWindow() creates an NSWindow before performing several operations that can throw. DarwinPlatform.createWindow() only adds the window to its registry after the entire function succeeds. If a later step fails—such as media-delegate installation, Auto Layout setup, material setup, or the initial WebKit load—the function exits without closing or releasing the partially created window. If the failure happens after raiseWindow(), this can leave a visible but untracked window that the normal window-management commands cannot address. The Windows creation path explicitly closes the controller and destroys the native window on failure; the macOS path has no equivalent cleanup guard. See window-create.ts, platform.ts, and window-open.ts.

## Browser surfaces can survive their host's identity being reused

The shared SurfaceStore records a surface's owner by window label only. It checks whether that label is currently open when a surface is accessed, but does not remember which native window instance originally owned it. That creates a concrete lifecycle failure: open a browser surface in a window labelled main; close that window, leaving the surface record until a later browser command; reopen a different native window using the label main; access the old surface — windowOpen("main") now returns true, so the stale surface is treated as belonging to the new window. On Linux this can leave a stale WebKit widget pointer; on Windows the old surface handle may have been freed and reused. The check needs a native window generation or instance identity, not just a reusable label. See browser-surfaces.ts, linux/browser.ts, and windows/browser.ts.

## Browser surface creation has incomplete exception cleanup

The browser adapters clean up when native operations return an ordinary failure status, but their outer catch blocks do not consistently clean up when a native call throws after allocating a resource. Concrete cases:

- macOS: after newWebview() succeeds, failure to allocate the host NSView returns immediately without releasing the WebView.
- Linux: if place() throws after newView() succeeds, the catch returns an error without closing that WebView.
- Windows: if surface() throws after creating the child HWND, the catch returns an error without releasing the child.

This makes native allocation failures and FFI exceptions capable of leaking views, widgets, or windows. The cleanup should cover exceptions as well as explicit false return values. Relevant files: darwin/browser.ts, linux/browser.ts, and windows/browser.ts.

## High-priority finding: browser.open trusts a spoofable window label

This is more serious than the stale-owner problem above. The bridge explicitly documents PluginContext.window as a page-supplied routing hint, not authority. The caller can choose that hint in its invoke request; the bridge uses the bearer token—not the hint—to determine which window's capabilities apply.

However, browser.open passes ctx.window straight into BrowserOpenInput.owner. The platform then resolves that label to a native window and attaches the new browser surface there. A page with browser:open permission can therefore claim another open window's label and place a browser surface in that window. It can also subsequently address surfaces globally by label, because the other browser commands do not verify the caller's ownership. This violates the bridge's explicit trust boundary. The owner must be derived from the token-bound window identity, not the request's routing hint. Evidence: define.ts, invoke.ts, browser.ts, and browser-platform.ts.

Browser popup events also cross the window boundary — browser:popup includes the popup URL and surface label, and the bridge's Events implementation broadcasts each emitted frame to every connected page. Any connected document can therefore receive popup URLs from browser surfaces it does not own. Qualification: the event system explicitly defines ctx.emit as app-wide broadcast, so this is consistent with the current event contract and should not be labelled an access-control bypass; it remains a privacy consideration because the payload contains the full URL. The spoofable owner label is a separate issue: it affects which native window receives the surface, not merely which pages receive an event.

## High-priority finding: database.query and database.get can execute writes

The database API separates exec, query, and get, but only exec uses Statement.run(). The other two pass the supplied SQL directly to Statement.all() and Statement.get(). There is no check that their SQL is read-only. SQLite executes data-changing statements through these methods too. For example, a caller can use INSERT ... RETURNING through query or get, and a plain write statement can also be stepped to completion through all(). If an app grants database:query or database:get but withholds database:exec, those grants do not actually prevent the page from modifying a writable database. The command names imply a read/write distinction that the implementation does not enforce. Relevant files: database.ts, database-sql.ts, and define.ts.

Database files are not given the private permissions used by the other stores. store and stronghold explicitly create their data files with mode 0600. The SQLite database path does not: ensureDatabaseFile() creates the parent directory with default permissions, then opens the file using new Database() without tightening its permissions. SQLite's normal POSIX file-creation mode is 0644, subject to the process umask. With a typical 022 umask and a traversable data directory, database contents can therefore be readable by other local users. This is particularly relevant on Linux or when CRUST_DATA_DIR points to a shared directory. The database should be created or changed to owner-only permissions. Relevant files: database-name.ts, database.ts, store-file.ts, and stronghold-file.ts.

## Further macOS Objective-C ownership leaks

- dock.setBadge() leaks its constructed NSString on each call.
- Open/save panels leak their title and suggested-name strings; panel_set_file_types() also leaks each extension string.
- QuickLook's pv_file_url() leaks the path string each time it creates a preview URL.

These are bounded only by how often the respective APIs are called, not by a fixed process limit. The relevant files are dock.c, panels.c, open_panel.c, save_panel.c, and preview.c.

Severity correction for the browser.open finding: the bridge still authorises the command using the caller's token, so this does not let the page inherit another window's capabilities. The defect is narrower: the page-controlled routing hint can select another window as the native UI target, despite the plugin promising to open in the caller's window. It is a cross-window UI-integrity and ownership violation, not a grant-escalation vulnerability.

## macOS dev-mode bridge can be disabled by a previously created tokenised window

installContentWorldBridge() checks whether the shared WebKit configuration already has scripts before checking whether the new document URL contains a token. The configuration is deliberately shared across windows. After any tokenised window installs the two scripts, a later window with a tokenless development URL sees scriptsOn(web) > 0 and returns true immediately. That contradicts the documented development fallback: a tokenless Vite page should use window.__CRUST__, not the content-world bridge. The injected page script instead defines window.crustInvoke, while the isolated script has an empty token. Invocations then go to the bridge with an empty bearer credential and fail. The existing tests cover tokenless installation before any scripts exist, and tokenised installation after that. They do not test the important reverse order: tokenised window first, tokenless development window second. Relevant files: content-world.ts, webview-configuration.ts, and content-world.test.ts.

---

# Continuation 4 (filesystem, network, dialogs, keychain)

Filesystem scope: remove and rename operate on symlink targets, not the supplied paths. The scope checker canonicalises paths with realpath(). That is appropriate for checking where a read or write will land, but the same resolved path is then passed to rm() and rename().

For a symlink pointing to another location inside the allowed scope:

- fs.remove(link) removes the target file or directory and leaves the symlink dangling.
- fs.rename({ from: link, to }) moves the target and leaves the original symlink dangling.
- A destination that is itself a symlink is also resolved, so the target is overwritten instead of replacing the link.

This is a filesystem-operation semantics bug and can cause unexpected deletion or movement of real data. The scope check should resolve and validate the target while the mutation operates on the intended directory entry, with explicit rules for symlinks. Evidence: fs.ts, fs-scope-path.ts, and fs.test.ts. Existing tests cover ordinary files and directories, but not symlink mutation.

Database scope: a symlink race can escape the data directory. ensureDatabaseFile() canonicalises the database path and checks that the resolved target is inside the configured root, but then returns the original, unresolved path. database.open passes that original path to SQLite. If a symlink is replaced after the check but before SQLite opens the file, SQLite follows the replacement. A path that passed the scope check can therefore resolve outside the database directory at the moment it is opened. This is the same class of time-of-check/time-of-use problem the filesystem plugin's dedicated regression test was written to prevent, but the database path has no equivalent protection. See database-name.ts, database.ts, and database-scope.test.ts.

Network interception: rule count is unbounded. The network plugin limits each pattern's length, each pattern's wildcard count, each response body, and the retained log. It does not limit the number of rules or the total size of the stored rule set. Every intercepted request runs rules.find(...) synchronously in the WebKit scheme-handler callback. A page with network:setRules permission can submit a very large array of short rules and force every later request to scan that array on the main thread. The bridge's 2 MiB request-body limit places an upper bound on one submission, but does not make repeated linear scans cheap. This is a UI-denial-of-service risk. Add a maximum rule count and preferably an aggregate rule/body budget, then test the rejection boundary. See network-rules.ts, network.ts, and network-registration.ts.

Linux file dialogs: a second request can silently replace the first. The macOS dialog shim explicitly refuses a second request while a sheet is active. The Linux implementation does the opposite: shim_dlg_start() calls shim_dialog_release() before creating the next chooser. The JavaScript adapter has only one pending waiter, but it does not reject a second pickOpen() or pickSave() while the first is waiting. So a second invoke can destroy the first chooser and replace the shared native status and path buffers. The first promise may then read the second request's result, or report that its panel disappeared. Linux needs the same busy guard as macOS, before it releases or resets any live dialog. See 84_dialog_calls.c, 83_dialog.c, and dialog.ts.

Linux file dialogs: selected paths are silently truncated. The Linux shim stores each selected path in a fixed 1,024-byte buffer and copies only the first 1,023 bytes. Linux permits paths longer than that (up to the platform's path-length limit), but the adapter has no truncation flag and accepts the resulting non-empty string as a valid selection. A user can therefore select a real file and the application receives a different, truncated path. This is the Linux counterpart of the Windows long-path defect found earlier. See 83_dialog.c and dialog.ts.

Linux file dialogs: native dialog objects are not unreferenced. gtk_file_chooser_native_new() returns a referenced GObject. The release path calls gtk_native_dialog_destroy() and clears the pointer, but never calls the already-resolved g_object_unref() function on the dialog itself. Destroying the native dialog does not release the caller's reference. Repeated file-picker use can therefore leak one GTK object per dialog. The same release path is used after both accepted and cancelled dialogs. See 84_dialog_calls.c and 83_dialog.c.

Windows keychain: service/account names can collide. The Windows adapter combines the service and account into one Credential Manager target name using a literal backslash: service + "\\" + account. Neither field rejects backslashes. As a result, two distinct credential identities produce the same target — service "accounts\work" with account "token", and service "accounts" with account "work\token". A write through either identity can overwrite the other credential; get, delete, and list can also return or affect the wrong logical entry. The macOS and Linux adapters store the two fields separately, so this is a Windows-specific consistency and secret-isolation defect. The fix is to encode the two components unambiguously, or reject the separator in both fields. See 48_keychain.c and keychain.ts.
