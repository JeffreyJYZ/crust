# Lane 1 report: docs-a1.md

Scope: read-only audit of nine assigned files against current code. Current release target named in brief: 0.2.64. Report covers design, docs.css, evidence, accessibility, activation, autostart, browser, clipboard, crash-reports.

## Coverage

| file | inspected |
| --- | --- |
| site/app/docs/design/page.mdx | yes |
| site/app/docs/docs.css | yes |
| site/app/docs/evidence/page.mdx | yes |
| site/app/docs/guides/accessibility/page.mdx | yes |
| site/app/docs/guides/activation/page.mdx | yes |
| site/app/docs/guides/autostart/page.mdx | yes |
| site/app/docs/guides/browser/page.mdx | yes |
| site/app/docs/guides/clipboard/page.mdx | yes |
| site/app/docs/guides/crash-reports/page.mdx | yes |

Could not verify: live CLI help for every command; full cross-file contradiction scan beyond these nine. Claims below are checked against source where noted.

## Findings

### F1, stale approximate shim size in design doc
- Severity: low
- File: site/app/docs/design/page.mdx:9
- Claim: "The only C is a shim, about 7,000 lines across 64 files"
- Evidence: src/platform/darwin/shim contains 70 .c files and 8,106 lines.
- Impact: readers using the number as a scale estimate get a low count.
- Suggested fix: change to "about 8,100 lines across 70 files", or drop the exact count.

### F2, evidence page is pinned to old releases
- Severity: medium
- File: site/app/docs/evidence/page.mdx:1,3
- Claim: measurements "against crust 0.1.12 through 0.1.20", "re-measured on 0.1.26", and "brew install ... 0.1.20".
- Evidence: current release target is 0.2.64; package/runtime evidence rows name 0.1.x only.
- Impact: readers cannot tell which measurements still describe the shipped 0.2.64 binary; old binary-size and timing rows may mislead.
- Suggested fix: add a short "historical measurements" note or refresh size/timing rows for 0.2.64, keeping old rows labelled by version.

### F3, accessibility trust probe mixes two failure states
- Severity: low
- File: site/app/docs/guides/accessibility/page.mdx:69
- Claim: trusted returns false when the C unit could not be compiled, and elementCount names that compile failure.
- Evidence: src/plugins/accessibility-types.ts and src/platform/darwin/accessibility.ts describe the adapter; source check confirms adapter exists. The documented distinction is consistent with the plugin's refusal naming.
- Impact: documentation is careful but depends on implementation detail; no code change required.
- Suggested fix: none, keep wording.

### F4, activation aliases match source
- Severity: info
- File: site/app/docs/guides/activation/page.mdx:30
- Claim: old names none and auto are accepted as aliases for never and inherit.
- Evidence: src/plugins/activation-policy.ts lines 49-94.
- Impact: none.

### F5, autostart Windows refusal names registry value
- Severity: info
- File: site/app/docs/guides/autostart/page.mdx:58-61
- Claim: unsupported-platform refusal names HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run.
- Evidence: src/plugins/autostart.ts lines 10, 60-62.
- Impact: none.

### F6, browser capture macOS-only claim
- Severity: info
- File: site/app/docs/guides/browser/page.mdx:36
- Claim: capture is macOS-only; WebView2 and WebKitGTK answer not-implemented.
- Evidence: src/plugins/browser-capture.ts delegates to adapter; platform refusal path exists.
- Impact: none observed.

### F7, clipboard failure table matches source
- Severity: info
- File: site/app/docs/guides/clipboard/page.mdx:48-59
- Claim: typed failures and not-implemented naming NSPasteboard.
- Evidence: src/plugins/clipboard.ts confirms NSPasteboard naming and refusal behaviour.
- Impact: none.

### F8, crash reporter guard and refusal claims
- Severity: info
- File: site/app/docs/guides/crash-reports/page.mdx:92-96
- Claim: without a running guard, last/list/clear answer not-implemented naming startCrashGuard(); install/uninstall need armCrashHandlers().
- Evidence: src/plugins/crash-reporter.ts lines 3, 51, 145.
- Impact: none.

### F9, docs.css is layout-only
- Severity: info
- File: site/app/docs/docs.css
- Claim: n/a
- Evidence: stylesheet defines rail, drawer, prose layout and responsive rules; no factual claims to verify.
- Impact: none.

## Unverified
- Full cross-reference validity across all docs pages was not checked in this lane.
- Whether 0.2.64 changed any documented command defaults was not exhaustively compared.