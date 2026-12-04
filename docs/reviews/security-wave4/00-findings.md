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
