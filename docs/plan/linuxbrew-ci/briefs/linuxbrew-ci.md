# Linuxbrew CI for the crust Homebrew formula

Goal: close the gap that the `JeffreyJYZ/homebrew-tap` formula has Linux branches but no Linux CI job proving `brew install` and `brew test` on Linux. The job should exercise the formula as a maintainer would, from the formula file in the tap repository.

Repository facts:
- Tap checkout is `/Users/jyz/dev/worktrees/homebrew-tap/main` on `main`, remote `bot` is `https://github.com/JeffreyJYZ/homebrew-tap.git`.
- Formula is `Formula/crust.rb` in the tap repository. It has `on_macos` source install, `on_linux` arm64 and x64 prebuilt release assets, `depends_on "bun"`, and a `test do` block that checks `crust --version`, `crust --help`, and `crust init probe --react`.
- Tap repo has no `.github/workflows` directory today.
- Crust repo checkout is `/Users/jyz/dev/crust`, currently clean on `main` at `346b08fb`.
- Crust `AGENTS.md` applies. Read it before editing anything.

Shared rules:
- DO NOT WASTE TURNS: do as much as possible in one turn/response, batch every independent call, chain dependent steps, never yield between them.
- Never run rg/fd/find/grep without an explicit path; never scan from /, ~ or a repo root.
- Never use `sed`; use `read` or `sd`. Never use `grep`/`find`; use `rg`/`fd`. Never use a bare `true` command.
- One writer per file. Only edit files assigned to your lane.
- No background shells of any kind; run targeted foreground checks only. Never start a CI watch. Never ask a human.
- Never use `agent-desktop`, move a cursor, synthesize input, or take GUI focus.
- Do not run the full crust gate. Only targeted checks relevant to your lane.
- No em dash in files, commits, PR text or comments; use comma, colon or full stop.
- Never leave work only in chat; write files and a final report. Never touch files owned by another lane.
- Every claim in a report names the command or file that produced it.

## Lane 1: tap workflow implementation

Owner: you write only `/Users/jyz/dev/worktrees/homebrew-tap/main/.github/workflows/linuxbrew.yml` and git commits on a new branch in that tap checkout; push branch to `bot` and open one PR against tap `main` as jyzbot. Do not merge, do not edit formula unless a real Linux incompatibility is proven, and do not wait for CI.

Deliverable:
1. A GitHub Actions workflow in the tap repo that runs on pull_request, push to main, and workflow_dispatch, with a Linuxbrew job on Ubuntu that installs Homebrew on Linux headlessly and tests the checked-out PR formula exactly as merged tap formula would install. Prefer local checkout of the PR tap content over the published tap main, because PRs here bump formula hashes before merge.
2. The job must prove `brew install` succeeds and run `brew test` for the formula. Treat formula audit separately if audit is noisy; the real install and formula test are the gate.
3. Pin any GitHub Action to its current release tag; verify with `gh api repos/<owner>/<repo>/releases/latest` or tag lookup rather than memory. Do not use a floating `@main`.
4. Validate YAML with a real parser (`ruby -ryaml -e 'YAML.load_file(...)'` or equivalent). Commit on a new branch, push to `bot` using the branch name explicitly (never `HEAD:main`), and open a PR with `gh pr create` as jyzbot. Include the exact command to test locally in the PR body if useful.
5. Report the PR number, files changed, branch name, validation command and output, and any unresolved risk about Linuxbrew behavior. Do not report CI status promised later; the coordinator watches CI.

Technical hints to verify, not assume: official Homebrew Linux installer is non-interactive with `NONINTERACTIVE=1`; `brew shellenv` is required in each shell step; to test the PR formula without publishing, either use a local tap path populated from the checkout or another documented Homebrew mechanism; `depends_on "bun"` will pull Homebrew core bun, so allow that install time. Test x64 on `ubuntu-latest` first. If you can prove ARM64 Linuxbrew on GitHub's `ubuntu-24.04-arm` runner is supported and cheap, add it as a separate job or matrix entry; if not proven, keep x64 only and state why.

## Lane 2: Linux ARM64 and Homebrew CI research

Read-only research lane. No file edits, no commits, no pushes. Report findings with URLs or command outputs.

Questions:
1. Does Homebrew officially support Linux ARM64 (aarch64) and is there a working GitHub-hosted ARM64 Linux runner (`ubuntu-24.04-arm` or similar) for public repos? Check Homebrew docs and the official installer behavior.
2. Can the crust formula's `on_linux on_arm` branch be exercised on such a runner, or is Linuxbrew officially x86_64 only and the ARM branch should stay untested? Give a clear recommendation for lane 1's workflow.
3. What is the exact documented Homebrew on Linux setup for GitHub Actions, and does `Homebrew/actions/setup-homebrew` exist at a current release tag? If so give the current tag; if not, give the installer command.

## Lane 3: formula and workflow risk review

Read-only review lane. No file edits, no commits, no pushes.

Inspect `Formula/crust.rb` in `/Users/jyz/dev/worktrees/homebrew-tap/main` and existing crust release code under `/Users/jyz/dev/crust/scripts/release/` and `.github/workflows/` as needed. Report concrete risks for a Linuxbrew CI job:
1. Does `brew test` run the formula test block on Linux in the same way as macOS, and will `system bin/"crust", "init", "probe", "--react", dir: testpath` work from a downloaded standalone Linux binary with no GTK or WebKitGTK installed?
2. Does `depends_on "bun"` resolve on Linux for the formula, and is bun a core formula with Linux bottles?
3. Any formula syntax or test-block issue that would fail Linuxbrew audit or install despite the `on_linux` blocks.
4. Any release/tap sequencing issue that the new tap workflow could break when a formula PR updates all three hashes at once.
Name file paths and line numbers or commands in the report; keep the report complete but not padded.
