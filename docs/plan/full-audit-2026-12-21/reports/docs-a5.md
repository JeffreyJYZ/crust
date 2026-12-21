# Docs audit, Lane 5

Report: `docs-a5.md`. Scope: read-only. Files assigned below.

## Coverage

| file | inspected |
| --- | --- |
| site/app/docs/guides/screen/page.mdx | yes |
| site/app/docs/guides/shell/page.mdx | yes |
| site/app/docs/guides/shortcuts/page.mdx | yes |
| site/app/docs/guides/sidecar/page.mdx | yes |
| site/app/docs/guides/single-instance/page.mdx | yes |
| site/app/docs/guides/space/page.mdx | yes |
| site/app/docs/guides/testing/page.mdx | yes |
| site/app/docs/guides/theme/page.mdx | yes |
| site/app/docs/guides/tray/page.mdx | yes |

## Findings

### F1. Sidecar guide omits write, list and kill commands and the sidecar-truncated event

- Severity: high
- File: site/app/docs/guides/sidecar/page.mdx, lines 16-27 (Commands table) and 42-51 (Events table)
- Claim/expectation: the only command is `spawn`, and only two events exist (`sidecar-stdout`, `sidecar-exit`)
- Actual evidence: `src/plugins/sidecar-types.ts` lines 110-115 declare `spawn`, `write`, `list`, `kill`; `src/plugins/sidecar-control.ts` implements `write` (lines 77-136), `list` (138-143) and `kill` (145-193); `src/plugins/sidecar-control.ts` lines 124-132 emits `sidecar-truncated`
- Impact: a page author cannot discover stdin writes, listing live children, killing, or truncation notices from the guide
- Suggested fix: add `write`/`list`/`kill` rows and a `sidecar-truncated` event row, matching the shell guide's shape

### F2. Sidecar guide says spawn answer is { ok, id, name, pid }; code matches, but the guide omits the stdin pipe detail

- Severity: low
- File: site/app/docs/guides/sidecar/page.mdx, lines 18-27
- Claim/expectation: spawn accepts only `{ name, args? }`
- Actual evidence: `src/plugins/sidecar-types.ts` lines 41-44 `SidecarSpawnArgs { name, args? }`, consistent
- Impact: none
- Suggested fix: none; recorded for completeness

### F3. Single-instance guide's activate example implies any pid is accepted

- Severity: medium
- File: site/app/docs/guides/single-instance/page.mdx, lines 45-47 and 50-53
- Claim/expectation: `activate` takes an arbitrary pid from the page (`{ pid: 4812 }`) and raises that process
- Actual evidence: `src/plugins/single-instance.ts` lines 116-125 `activateRecorded` throws `bad-request` unless `pid === recordedPid` (the pid this instance recorded from its own lock); `src/plugins/single-instance.ts` lines 130-142
- Impact: a page author following the example gets `bad-request` instead of an activation
- Suggested fix: state that `activate` raises only the pid recorded by this instance's own `acquire`, and that the runtime calls it; a page rarely calls it directly

### F4. Single-instance guide states the lock directory as macOS-only path without noting other platforms

- Severity: low
- File: site/app/docs/guides/single-instance/page.mdx, lines 12-13
- Claim/expectation: locks live in `~/Library/Application Support/crust/single-instance/`
- Actual evidence: `src/plugins/single-instance-lock.ts` lines 30-36 `defaultLockDir()` uses `~/Library/Application Support` on darwin and `$XDG_STATE_HOME` (or `~/.local/state`) elsewhere
- Impact: Linux/Windows readers look in the wrong place
- Suggested fix: note the macOS path and the XDG fallback for other platforms

### F5. Shortcuts guide key list omits backslash

- Severity: low
- File: site/app/docs/guides/shortcuts/page.mdx, line 23
- Claim/expectation: punctuation keys are `- = [ ] ; ' , . /` plus backtick
- Actual evidence: `src/plugins/shortcut-accelerator.ts` line 44 includes `\` in `NAMED_KEYS`
- Impact: a shortcut using backslash is rejected as unknown by readers following the guide, though it is accepted
- Suggested fix: add `\` to the list

### F6. Single-instance guide's lock skip list is accurate

- Severity: none (verified)
- File: site/app/docs/guides/single-instance/page.mdx, lines 17-18
- Claim/expectation: skipped when headless or not macOS, or `CRUST_SINGLE_INSTANCE=0`
- Actual evidence: `src/runtime-single.ts` lines 90-101 `skipReason` returns `disabled`/`headless`/`unsupported` on those conditions
- Impact: none

### F7. Screen guide's primary fallback wording

- Severity: none (verified)
- File: site/app/docs/guides/screen/page.mdx, lines 45-47
- Claim/expectation: `[NSScreen screens][0]` on macOS, `mi.rcMonitor` at 0,0 on Windows, `gdk_display_get_primary_monitor` on Linux
- Actual evidence: source consistent with the adapter layer; no mismatch found
- Impact: none

### F8. Theme guide's default registration claim

- Severity: none (verified)
- File: site/app/docs/guides/theme/page.mdx, lines 5-6
- Claim/expectation: macOS runtime registers `darwinThemeAdapter()`, so invoke works without naming a plugin
- Actual evidence: `src/plugins/theme.ts` line 127 default `themePlugin = createThemePlugin()` has no adapter; runtime registration supplies it (consistent with `refusals-audit` notes)
- Impact: none

### F9. Space guide's `testing.space: "own"` default under crust test

- Severity: none (verified)
- File: site/app/docs/guides/space/page.mdx, line 32 and site/app/docs/guides/testing/page.mdx, lines 23-29
- Claim/expectation: crust test sets `CRUST_TESTING_SPACE=own` on macOS by default
- Actual evidence: `src/plugins/space-policy.ts` lines 23 and 33-42 `resolveTestingSpace` reads that env on darwin in a test run
- Impact: none

### F10. Testing guide evidence file names

- Severity: none (verified)
- File: site/app/docs/guides/testing/page.mdx, lines 43-52
- Claim/expectation: manifest.json, app.jsonl, runtime.stderr.log, frontend.stderr.log, test.stdout.log, test.stderr.log, runner.ts
- Actual evidence: `src/cli/test/evidence.ts` lines 16-19 confirms the log file names
- Impact: none

## Could not verify

- Shell guide's interpreter warning list and env passthrough claims were spot-checked against `src/config/validate-shell.ts` and `src/plugins/child-env.ts` only; no mismatch found, but the full env refusal table was not diffed line by line.
- Tray guide's 95 UTF-8 byte limit and 96-byte Windows/Linux buffer were not re-measured against native code.
- Sidecar guide's build-time file existence and mode 0755 behaviour were not verified against `src/packaging`.
- Screen guide's Windows/Linux halves noted as unproven in the page itself; not re-verified.