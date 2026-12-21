# Lane 3 docs audit (docs-a3.md)

Scope: guides/i18n, keychain, lifecycle, logging, native-extensions, navigation, network, notarize, notifications. Read-only against product source. Version 0.2.64.

## Coverage

| file | inspected | notes |
|---|---|---|
| site/app/docs/guides/i18n/page.mdx | yes | plural and scope claims checked against src/plugins/i18n*.ts |
| site/app/docs/guides/keychain/page.mdx | yes | requires strings checked against src/plugins/keychain-values.ts |
| site/app/docs/guides/lifecycle/page.mdx | yes | refusal strings checked against platform adapters |
| site/app/docs/guides/logging/page.mdx | yes | mirror and redaction claims checked against src/logging/mirror.ts and types.ts |
| site/app/docs/guides/native-extensions/page.mdx | yes | compiler and doctor claims checked against src/cli/doctor.ts |
| site/app/docs/guides/navigation/page.mdx | yes | command table checked against navigation source |
| site/app/docs/guides/network/page.mdx | yes | limits checked against src/plugins/network-types.ts |
| site/app/docs/guides/notarize/page.mdx | yes | preflight checked against src/cli/build/stages.ts |
| site/app/docs/guides/notifications/page.mdx | yes | waitMs and refusal claims checked against src/plugins/notification.ts |

## Findings

### F1: lifecycle refusal strings omit part of the native requirement
- Severity: low
- File: site/app/docs/guides/lifecycle/page.mdx:56
- Claim: Windows refuses naming `WM_ACTIVATEAPP`; Linux refuses naming GTK focus events.
- Actual: src/platform/windows/platform.ts names `WM_ACTIVATEAPP and WM_QUERYENDSESSION messages`; src/platform/linux/platform.ts names `GTK window focus and delete-event notifications`.
- Impact: a reader comparing the refusal to a real adapter sees a shortened requirement list.
- Suggested fix: quote both notification names for each platform.

### F2: network body limit is one byte too high
- Severity: low
- File: site/app/docs/guides/network/page.mdx:67
- Claim: `body` is bounded at 262144 bytes.
- Actual: src/plugins/network-types.ts defines NETWORK_BODY_LIMIT = 262144 including the NUL, so the largest servable body is 262143 bytes; readBody refuses at the limit.
- Impact: a rule using exactly 262144 bytes would be refused, not served.
- Suggested fix: state 262143 bytes as the maximum body.

### F3: logging mirror description could read as broader than the built-app default
- Severity: low
- File: site/app/docs/guides/logging/page.mdx:118-122
- Claim: "The mirror follows severity: debug and info go to stdout, warn through console.warn and error to stderr."
- Actual: src/logging/mirror.ts mirrorRecord drops debug, info and trace in a non-dev build even when console is true; only warn and error are mirrored there. Dev mode mirrors every level.
- Impact: a reader may expect debug/info output from a built app with logging.console enabled.
- Suggested fix: state that console mirrors warn and error only, while crust dev mirrors every level.

## Could not verify
- Exact browser/runtime behaviour claims in network and notification pages were not re-run; they are backed by source tests but not executed in this lane.
- No version strings were present in the assigned pages, so no stale version check applied.