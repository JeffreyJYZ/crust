# Verification — process and output findings (2, 4, 5, 6, 8)

Scope: `src/plugins/{shell,shell-stream,shell-resolve,sidecar,sidecar-control,sidecar-process,sidecar-commands,sidecar-locate,sidecar-types}.ts`, `src/child-reap.ts`, `src/bridge/server/events.ts`, `site/app/docs/guides/sidecar/page.mdx`. Current `main`, read-only. Each claim was re-derived from the file; no process was spawned to test a hang, so the hang analysis is reasoned from the code.

## Verdicts

- **2 — unbounded sidecar output: confirmed but overstated.** No per-chunk cap and no ring in the sidecar path (`sidecar-process.ts:31-33`, `sidecar-control.ts:84-87`), but the bridge bounds queued frames at `EVENT_HIGH_WATER_MARK = 256` and drops new frames when a subscriber's queue is full (`events.ts:21`, `events.ts:99-105`). This is event-volume/CPU, not unbounded bridge memory.
- **4 — `shell.output()` hang: confirmed.** `shell.ts:128` awaits `record.drained` once `finished()` is true; `shell-stream.ts:70-71` loops on `reader.read()` with no deadline, abort signal, `destroy()`, or settled guard. A descendant holding the pipe prevents EOF, so the promise never settles.
- **5 — `shell.kill()` does not escalate: confirmed.** `shell.ts:181` is a bare `record.child.kill()`; the record is not removed and no timer follows it. A SIGTERM-ignoring child stays live and listed. Mitigation exists only at shutdown (`child-reap.ts:70,73-75`), not on the kill call.
- **6 — sidecar readers stuck after exit: confirmed but overstated.** The exit handler only clears the kill timer and deletes the registry entry (`sidecar-control.ts:88-91`); `streamText` has no cancel path (`sidecar-process.ts:28-34`). Yet the promise is fire-and-forget (`sidecar-control.ts:86-87`) and the command surface has no `output()`/`wait()` (`sidecar-types.ts:108-113`), so no page call can await it.
- **8 — symlink escape in `resolveSidecar()`: confirmed but overstated.** The resolver is lexical-only (`sidecar-locate.ts:44-51`) and `existsSync()` follows the link (`sidecar-control.ts:53`); the shell path uses `realpathSync` throughout (`shell-resolve.ts:8,37,146-174`). It requires write access to the app bundle's sidecar directory, which already means a compromised install.

## Evidence

### 2 — sidecar output

Emission path (`sidecar-control.ts:84-87`):

```ts
const stdout = (data: string) =>
    ctx.emit("sidecar-stdout", { id, name, text: data } satisfies SidecarStdout);
void streamText(child.stdout, stdout).catch(() => undefined);
void streamText(child.stderr, stdout).catch(() => undefined);
```

Reader (`sidecar-process.ts:30-34`): every non-empty chunk becomes one `onText` call; no byte cap, no line splitting, no ring, no backpressure.

```ts
const { done, value } = await reader.read();
if (done) break;
if (value && value.byteLength > 0) onText(decoder.decode(value, { stream: true }));
```

The actual bound is a **per-subscriber dropped-event policy in the bridge**, not in the sidecar: `EVENT_HIGH_WATER_MARK = 256` (`events.ts:21`) on the `ReadableStream` (`events.ts:154`), and `if (subscriber.desiredSize !== undefined && subscriber.desiredSize <= 0) continue;` (`events.ts:104`). `sseFrame` still JSON-encodes every event before that check (`events.ts:100`), so CPU and event volume track the sidecar's write rate; a stalled page's queue cannot grow past 256 frames. The shell comparison is measured: `SHELL_OUTPUT_LINES = 500` and `MAX_LINE = 8192` (`shell-stream.ts:8-9`), with `LineRing.push` shifting the oldest line (`shell-stream.ts:20-29`) and `lineSink` emitting only kept lines (`shell-stream.ts:48-55`). A continuously-writing sidecar therefore floods a listening page with one event per chunk while a shell program is capped at 500 lines per stream and 8192 characters per line; no bridge memory grows without bound either way.

### 4 — `shell.output()`

`shell.ts:126-128`:

```ts
// The pipe closes just after the exit, so the ring is complete only
// once the drain has ended.
if (finished(record.child)) await record.drained;
```

`record.drained` is `Promise.all([drain(stdout, …), drain(stderr, …)]).then(() => undefined)` (`shell.ts:112-115`), and `drain` has only `for (;;) { const { done, value } = await reader.read(); if (done) break; … }` (`shell-stream.ts:70-71`). No `AbortSignal`, `setTimeout`, `Promise.race`, `reader.cancel()`, or `stream.destroy()` exists in `shell.ts` or `shell-stream.ts`. The `finished()` check is the trigger for the await, not a guard on the await itself. In dev, `CRUST_SIDECARS_DIR` does not apply; this is the shell plugin only.

The sidecar does **not** solve the same problem, but it cannot expose it: it never awaits its readers (`sidecar-control.ts:86-87`, `void streamText(...).catch(...)`), so a stuck descendant never blocks a command. The shell path is the odd one out because it is the only one that turns drain completion into a page-awaitable answer.

### 5 — `shell.kill()` vs sidecar escalation

Shell (`shell.ts:174-183`):

```ts
if (finished(record.child)) return { ok: true, killed: false, id };
record.child.kill();
return { ok: true, killed: true, id };
```

One signal, no timer, no registry deletion. `prune()` (`shell.ts:79-84`) runs only from `spawn` and deletes only `finished()` records; `list()` filters on `finished()` (`shell.ts:187`), so a child that ignores SIGTERM remains listed and callable by `output()`/`write()`/`kill()` indefinitely. The only later reaper is process-wide: `trackChild(child)` (`shell.ts:117`) + `installReapOnExit()` (`shell.ts:75`) → `reapChildren("SIGKILL")` on `process.on("exit")` and on SIGTERM/SIGINT (`child-reap.ts:67-77`). That is shutdown, not kill semantics.

Sidecar (`sidecar-commands.ts:105-129`) signals then arms a `setTimeout(..., grace)` that calls `kill("SIGKILL")` if the child is still present and not departed; `grace` defaults to `KILL_GRACE_MS = 2000` (`sidecar-process.ts:8`). The exit handler clears the timer (`sidecar-control.ts:89`). Reuse `makeControlCommands`'s `kill` pattern verbatim; its name is the one to copy.

### 6 — sidecar exit vs reader teardown

Exit handler (`sidecar-control.ts:88-105`):

```ts
const finish = () => {
    if (live.killTimer !== undefined) clearTimeout(live.killTimer);
    running.delete(id);
};
void child.exited.then((code) => { finish(); ctx.emit("sidecar-exit", {...}); }).catch(finish);
```

No reader is stored on `live` and no `reader.cancel()`/`stream.destroy()` is called. `streamText` (`sidecar-process.ts:28-34`) holds a `getReader()` and loops until `done`, so a descendant inheriting stdout/stderr leaves the read pending for the process lifetime. The promise is reachable only through `void streamText(...).catch(() => undefined)` (`sidecar-control.ts:86-87`); it is not returned, awaited, or exposed by `SidecarCommands` (`sidecar-types.ts:108-113`: `spawn`, `write`, `list`, `kill`). So the leak is real (a retained reader/stream), but there is no page-visible hang and nothing for the page to await.

### 8 — `resolveSidecar()`

Resolver (`sidecar-locate.ts:44-51`):

```ts
const parts = name.split(/[\\/]/);
if (parts.includes("..") || parts.includes(".")) return undefined;
const root = resolve(dir);
const target = resolve(root, ...parts);
if (target !== root && !target.startsWith(`${root}${sep}`)) return undefined;
return target;
```

`existsSync(target)` (`sidecar-control.ts:53`) follows a symlink, and `spawnChild([target, ...argv], ...)` (`sidecar-control.ts:70`) executes that path. No `realpath` appears in `sidecar-locate.ts`, `sidecar-control.ts`, `sidecar-process.ts`, or `sidecar-commands.ts`. `shell-resolve.ts` is the contrast: it imports `realpathSync` (`:8`), wraps it in `real()` (`:34-41`), canonicalises the allow list and cwd root (`:66-76`), and checks the real path on both cwd and program (`:80-102`, `:133-175`).

Precondition: the sidecar directory is `CRUST_SIDECARS_DIR` or `cwd` in dev, and `dirname(process.execPath)` in a built app (`sidecar-locate.ts:35-40`; see also `site/app/docs/guides/sidecar/page.mdx:14,51`). In a built app that is `Contents/MacOS/` inside a signed bundle; writing a symlink there already requires write access to the installed app. This is a hardening gap, not a boundary a page can cross.

## Table

| Finding | Verdict | Decisive `file:line` | What the code does | Smallest fix |
| --- | --- | --- | --- | --- |
| 2 — unbounded sidecar output | confirmed but overstated | `sidecar-process.ts:31-33`; `events.ts:21,104` | Each chunk is one `sidecar-stdout` event with no chunk cap or ring; bridge drops frames once a subscriber's 256-frame queue is full. | Cap decoded chunk bytes in `streamText`, or emit only when a listener exists; reuse `createLineRing` if per-line history matters. |
| 4 — `shell.output()` hang | confirmed | `shell.ts:128`; `shell-stream.ts:70-71` | Awaits both drains after exit with no deadline, abort, or destroy; inherited pipes never reach EOF. | `Promise.race([record.drained, deadline])` (or cancel both streams on `child.exited`) and return the ring as-is on timeout. |
| 5 — `shell.kill()` no escalation | confirmed | `shell.ts:181`; `sidecar-commands.ts:117-128`; `child-reap.ts:70` | One SIGTERM, record stays until `finished()`; only process shutdown reaps with SIGKILL. | Port the sidecar grace-then-SIGKILL timer into `shell.kill`, clearing it on exit. |
| 6 — sidecar readers stuck | confirmed but overstated | `sidecar-control.ts:88-91`; `sidecar-types.ts:108-113` | Exit handler clears timer and registry only; pending read is fire-and-forget and not page-awaitable. | Keep both readers on `LiveSidecar` and call `cancel()` in `finish()`. |
| 8 — symlink escape | confirmed but overstated | `sidecar-locate.ts:44-51`; `shell-resolve.ts:8,37` | Lexical containment plus `existsSync()`, which follows symlinks; shell uses real paths everywhere. | `realpathSync(target)`, repeat the containment check on the real path, then spawn the real path. |

## Closing note

Only findings **4** and **5** would be reported to a crust user: both are reachable through the page-facing API without any prior compromise, and both produce a stuck or unkillable process from ordinary calls. Finding **2** is a nuisance for a page that subscribes to a chatty sidecar, but the bridge's 256-frame drop policy already prevents unbounded memory, so it belongs in the docs as a "cap it yourself" note rather than a defect. Findings **6** and **8** are hardening notes dressed as defects: 6 has no page-reachable await, and 8 requires write access to the signed bundle (or the dev project directory) before it means anything. None of the five was "already fixed"; the sidecar's kill escalation and the shell's realpath checks show the patterns a fix should reuse.
