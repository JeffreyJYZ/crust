# Wait for published release assets in Linuxbrew workflow

Same lane 1, same branch `linuxbrew-ci-workflow`, same PR #115 in `JeffreyJYZ/homebrew-tap`.

Problem observed by review: crust's `scripts/release.ts` opens the tap formula-bump PR while the GitHub release is still a draft (assets uploaded, `publish` workflow not finished). A Linuxbrew CI run started immediately on that PR fetches a draft release asset URL and gets 404, so the formula-bump PR would show red even when the release is about to publish. The workflow must wait for the formula's asset URL to become publicly downloadable before `brew install`.

Task:
1. Edit only `.github/workflows/linuxbrew.yml` on the existing tap branch `linuxbrew-ci-workflow` in `/Users/jyz/dev/worktrees/homebrew-tap/main`.
2. Add a step before `brew install` that reads the version's stable URL from the checked-out tap formula on the current runner, for example via `brew info --json=v2 "${{ steps.homebrew.outputs.tap-name }}/crust"` and jq, then polls a HEAD request with curl until the URL answers success. On Linux this resolves to the release asset URL, which is 404 while the release is draft and 200 once published. Cap the wait at about ten minutes with a clear failure message naming the URL. Do not use the GitHub API (unauthenticated rate limits); poll the asset URL itself.
3. Keep the step fast when the URL already answers 200. Do not change the formula or other steps.
4. Validate YAML with `ruby -ryaml -e 'YAML.load_file(...)'`, commit to the existing branch, push to `bot` explicitly, and report the new commit hash. Do not watch CI and do not merge.

Shared rules: follow the original Linuxbrew CI brief rules: DO NOT WASTE TURNS; no blocked tools (`sed`, `grep`, `find`, bare `true`); no background shells; no CI watch; never use an em dash in text; report commands and outputs.
