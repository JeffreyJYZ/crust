# startup-launch lane

Branch `perf/startup-launch`, worktree `~/dev/worktrees/crust/startup-launch`. Report:
`docs/reviews/perf/12-startup-launch-attribution.md`.

- **finishLaunching 11 ms and menu install 1.8 ms come from one AppKit setup pool**: skip finish and
  menu install rises to 10-14 ms; stage total stays ~53 ms. Never quote either alone as recoverable.
- **Best measured order: setActivationPolicy, finishLaunching, menu install.** Menu first measured
  57-67 ms total; policy after finish made menu cost 11 ms again.
- **finishLaunching must precede the window** for the documented WebKit layer-drop reason in
  `appkit.ts`; no local probe can observe a dropped layer, so do not "disprove" it from an e2e pass.
- **Only measured win is deferring finishLaunching AND menu past the first frame**: pre-frame stage
  total 53.5 -> 40.5 ms, firstRaf median 362 vs 404 ms (noisy, 4 of 5 rounds). Needs an app-level
  post-first-frame hook plus layer proof, outside this lane.
- **Preflight 2.4 ms is AppKit first-touch warm-up, not 105 selector checks**: second pass 0.04 ms,
  and checking only 56 entries still costs 2.3 ms. Splitting the list recovers nothing.
- **NSApplicationLoad ~38 ms is inside the bare floor** (`startup-bare.c` calls it); skipping it
  moves the cost to sharedApplication, total unchanged. Never count it as crust overhead.
- **startup probe numbers are contaminated at load ~2**; trust per-process stage deltas, treat
  firstRaf totals as directional (one A/B round inverted).
