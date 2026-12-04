# Security review findings — wave 3 (incoming, unverified)

Provenance: pasted into the session by the owner on 2026-12-01. Reproduced as received. Nothing in this
file has been checked against the tree yet; the verification reports live beside it.

Scope as claimed by the review: `runtime-host.ts`, `shell.ts`, `shell-stream.ts`, `sidecar-control.ts`,
`sidecar-process.ts`, `window-create.ts`, `handler.ts`, `runtime.ts`, `downloads.ts`.

## Findings confirmed so far

### 1. Child processes inherit the bridge credential — security issue.

I verified this in the current source, not just in an old review:

- runtime-host.ts puts CRUST_BRIDGE_TOKEN into the runtime environment.
- shell.ts passes { ...process.env, ...plan.env } to every spawned process.
- sidecar-control.ts passes process.env to every declared sidecar.
- Both plugins expose child output back to the page.

That means a page with access to either process API can potentially retrieve the bridge token through a
child process. The shell test fixture even includes printenv in its allowlist. This issue was documented
in an earlier security review, so I'm classifying it as a known defect still visible in the current
source, not a new discovery.

### 2. Sidecar output has no visible output limit.

The current sidecar-control.ts streams both stdout and stderr directly into bridge events.
sidecar-process.ts forwards every chunk without a size cap or backpressure mechanism. The shell plugin,
by contrast, uses a bounded line ring.

This creates a potential resource-exhaustion path if a declared sidecar produces output continuously.
I'm checking the related tests and later review notes before deciding whether to classify it as an
outstanding defect.

### 3. A window can be created with another window's privileges — high-severity privilege escalation.

I traced this end to end in the current source:

1. In a built app, runtime.ts records the bridge's process token using setBridgeToken(..., bridge.url).
2. window-create.ts reads that token with currentBridgeToken().
3. It takes the label supplied to window.create, puts that label in the new document URL, and appends the
   process token.
4. handler.ts accepts that process token as a seed and mints a document token bound to the URL's label.
5. The capability system grants authority based on that bound label.

So, if main is allowed to call window:create and admin has more privileges, a compromised main page can
request a window labelled admin. The new page receives admin authority. The bridge's own comments say a
page must not be able to mint a token for a label of its choosing, but this path appears to permit
exactly that.

This is more serious than the child-environment leak. It is a privilege-boundary failure in built apps.
The existing capability-binding tests verify that a page cannot simply change its request-body label, but
they do not test this window.create route. Relevant source: runtime.ts, window-create.ts, handler.ts.

A proper fix is to stop giving window.create the process seed. The host should mint a child document
token only after checking that the caller is authorised to create that specific label — or, more simply,
prevent a page from selecting a more privileged label.

## More issues confirmed in the current source

### 4. shell.output() can hang indefinitely after the direct child exits.

shell.output() waits for both output streams to finish once the child exits. But if that child starts a
background descendant which inherits stdout or stderr, the pipes remain open. The readers then never
receive EOF, so the promise never resolves. The current implementation has no timeout or cancellation for
this case.

### 5. shell.kill() does not escalate to SIGKILL.

It calls record.child.kill() once. A child that ignores SIGTERM remains alive and stays in the process
registry. The sidecar API already implements a grace period followed by SIGKILL; the shell API does not.

### 6. Sidecar output readers can remain stuck after the sidecar exits.

The sidecar exit handler removes the process from the registry, but it does not cancel or release the
stdout/stderr readers. If a descendant inherited those pipes, the readers can remain pending
indefinitely.

### 7. Download history grows without a limit.

downloads.ts inserts every download into entries, including completed, failed and cancelled downloads.
There is no deletion or pruning in the current file, and downloads.list() returns the entire map. A
long-running app can therefore accumulate an ever-growing map and response payload.

## Additional checks and test gaps

### 8. A declared sidecar can escape its bundle through a symlink.

resolveSidecar() checks lexical path containment, but never calls realpath(). existsSync() follows
symlinks, and Bun.spawn() executes the resolved target. If the sidecar directory is writable, a declared
binary can be replaced with a symlink to an executable outside the bundle. This is conditional on being
able to modify that directory, but the missing real-path check is real.

### 9. The tests do not cover several of these failure cases.

I checked the current shell and downloads tests:

- Shell tests cover ordinary termination, but not a child that ignores SIGTERM.
- Shell tests do not cover a descendant keeping output pipes open after the parent exits.
- Sidecar tests cover ordinary output and exit events, but not descendants keeping pipes open or
  unbounded output.
- Downloads tests cover completion and cancellation, but not pruning old entries.

## Things checked that are already fixed

I also checked several historical findings rather than blindly repeating them:

- build.assets and app.icon now reject paths outside the project.
- CSP validation now accounts for script-src-elem.
- Duplicate configured window labels are rejected.
- Shell executable and working-directory checks use real paths.
- Child processes are now tracked and reaped on shutdown.

One important distinction: bridge events are currently broadcast to all connected windows. The
repository's latest review explicitly describes this as intentional app-wide behaviour, so I am not
counting it as a confirmed defect. Applications must nevertheless avoid putting window-private
information in those events.

## Current priority order

| Priority            | Finding                                                 |
| ------------------- | ------------------------------------------------------- |
| Critical to fix first | window.create can cross capability boundaries          |
| High                | Child processes inherit the runtime environment and secrets |
| Medium              | shell.output() can hang indefinitely                    |
| Medium              | shell.kill() lacks forced termination                   |
| Medium              | Sidecar symlink escape when its directory is writable   |
| Low–medium          | Unbounded sidecar output and stuck readers              |
| Low–medium          | Download history grows indefinitely                     |

The repository also contains earlier reviews documenting several of these problems. I have checked the
relevant current source rather than assuming those reports are still accurate.
