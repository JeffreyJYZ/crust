# E — the `-1` pump branch serviced no AppKit events

## Step 1 — confirmation

Read `src/platform/darwin/shim/50_app.c` and `src/platform/darwin/pump.ts` before any edit.
The report is correct: option 1, the `-1` branch genuinely never serviced events.

Quoted from `50_app.c` before the change:

```
88:  static int shim_window_occluded(obj_t win) {
92:      obj_t sel = sel_registerName("occlusionState");
94:          long long state = ((long long (*)(void *, void *))objc_msgSend)(win, sel);
95:          return (state & 2LL) == 0;
134:         if (!shim_window_occluded(win)) anyPainting = 1;
136:     return anyPainting || !anyWindow;
151: } else if (!shim_any_window_painting(app)) {
152:     // -1 tells the JS pump to back off: AppKit has no visible window to service.
153:     result = -1;
154: } else {
155:     obj_t event = ((obj_t (*)(void *, void *, unsigned long, obj_t, obj_t, signed char))
157:         app, sel_registerName("nextEventMatchingMask:untilDate:inMode:dequeue:"), ~0UL, 0, mode, 1);
```

The `else if` at `:151` returns through the single drain at `:167` without reaching the dequeue at
`:157`. The only paths to `nextEventMatchingMask:` were the painting fast path (`:154`) and, with a
nil date, the non-blocking dequeue there. So a window that is ordered front but never activated —
visible bit set, composited bit clear, `8192` in this repo's own record — read as occluded, and that
tick dequeued nothing, including the Dock's responsiveness ping. JS kept answering on the same
thread because the pump timer never stopped; only AppKit starved.

Quoted from `pump.ts`:

```
7:  /** The shim's -1 means every window is occluded, so WebKit has stopped painting. */
73:             // A null from an unbound shim symbol is a normal tick; only -1 means occluded.
74:             const status = Number(tick() ?? 0);
76:             const interval = status === -1 ? slowMs : intervalMs;
77:             progressMs += interval;
94:             timer = setTimeout(step, interval);
```

`-1` changes only the JS cadence (100 ms, `:8`). It was the C callee that turned a paint-only
signal into "no event service". That is the conflation in the brief: nothing needs painting is not
the same as nothing needs servicing.

Live `CRUST_PUMP_STATS=1` tps: **INCONCLUSIVE**, not measured. Getting a never-activated visible
window and a tps print needs a real app launch, and a launch that could take focus is not allowed
here. The corroboration already held (100 ms cadence off the active Space, 16 ms otherwise, and a
healthy ticking pump sitting 98% in `kevent64`) stays consistent rather than fresh evidence.

## Step 2 — fix and the reference

Reference: **BunKit**, `native/src/runloop.m`, `br_pump()` (read upstream at
`https://raw.githubusercontent.com/scarletindustries/bunkit/master/native/src/runloop.m`; this repo's
`research/bunkit.md` §5.1 already records the same shape). BunKit drains
`nextEventMatchingMask:untilDate:inMode:dequeue:` on every call, sets the deadline to `distantPast`
after the first event, and gates only `updateWindows` on "events handled or every 50th idle pump".
It never lets a quiet app stop the event loop. That is the pattern followed here.

Patch in `50_app.c`:

```
157:         int painting = shim_any_window_painting(app);
158:         obj_t event = ((obj_t (*)(void *, void *, unsigned long, obj_t, obj_t, signed char))
160:             app, sel_registerName("nextEventMatchingMask:untilDate:inMode:dequeue:"), ~0UL, 0, mode, 1);
161:         if (event) {
162:             ((void (*)(void *, void *, obj_t))objc_msgSend)(app, sel_registerName("sendEvent:"),
164:             ((void (*)(void *, void *))objc_msgSend)(app, sel_registerName("updateWindows"));
165:             result = 1;
166:         } else {
167:             result = CFRunLoopRunInMode(mode, 0.00025, 0);
168:             // -1 tells the JS pump to slow its cadence. Every tick still services events.
169:             if (!painting) result = -1;
170:         }
```

The dequeue and `sendEvent:` now precede any possible `-1`, and use the same non-blocking nil date
as before. `updateWindows` still runs only when an event was handled, so the paint work stays gated.
`-1` survives as the JS cadence backoff; its meaning in `pump.ts` is unchanged apart from the
comment. `occlusionState` stays the paint signal: it is AppKit's composited-bit answer, and the fault
was the scope of the gate, not the signal. `window.capture`, `prime` and `testing.hold` were not
touched. `pump-pool.test.ts`'s old "occluded windows stop the tick" expectation was renamed to
"slow the cadence but still report -1"; it now asserts the backoff's output, not a skipped tick.

## Step 3 — proof

`src/platform/darwin/pump-event-service.test.ts` is the red-then-green proof. It reads the C source,
finds `result = -1;`, the dequeue selector and `sendEvent:` inside `int shim_pump(`, and asserts the
dequeue and dispatch come before the backoff, that the backoff is `if (!painting) result = -1;` and
that no early `return` sits between pool creation and drain.

Before the patch, `bun test src/platform/darwin/pump-event-service.test.ts`:

```
error: expect(received).toBeLessThan(expected)
Expected: < 456
Received: 613
(fail) the -1 pump backoff > dequeues and dispatches events before it can report -1
(fail) the -1 pump backoff > limits the backoff to the returned status, not the dequeue path
1 pass / 2 fail
```

`456` was the byte offset of `result = -1;` and `613` of the dequeue: the skipped tick, measured.
After the patch the same file, plus `pump-pool`, `pump-cadence` and `shim` tests:

```
17 pass
0 fail
74 expect() calls
```

What a source assertion cannot prove is the real AppKit outcome: the Dock ping actually reaching
`sendEvent:` while a never-activated window is open, and the ~10 tps versus ~50 tps gate. That needs
a launched app with `testing.activation: "none"` and a `CRUST_PUMP_STATS=1` read, so it stays a
device-only assertion. The stand-in is the ordering proof in C source plus the existing
`e2e:occlusion` suite, which runs exactly that never-activated window case.

## Gates

```
bun check                 ✓ No type errors in 1,443 files [221.90ms]
bun test (four darwin files) 17 pass / 0 fail / 74 expect() calls
bun run check:lines       PASS no file exceeds 200 lines under src, scripts, examples, site, templates
bun run e2e:occlusion     PASS 42/42 assertions 28.0s
```

The e2e's four arms all ran with `testing.activation: "none"`, reported `not active` and
`never fronted` in every arm, left `pids=[]` and removed its scratch tree. `document.hasFocus()`
read false. The pointer readings are read-only `CGEventGetLocation`, moved only by the human.

No commit, no push, no CI watch. Files changed: `src/platform/darwin/shim/50_app.c`,
`src/platform/darwin/pump.ts`, `src/platform/darwin/pump-pool.test.ts`, and the new
`src/platform/darwin/pump-event-service.test.ts`, plus this report.
