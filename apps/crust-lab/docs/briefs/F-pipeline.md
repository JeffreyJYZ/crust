# Lane F: the drop reader and the build pipeline

Read `~/dev/apps/crust-lab/README.md`, `docs/briefs/R-recipe.md` and `docs/briefs/P-plumbing.md` first. R and P are measured truth; do not re-derive them.

The scaffold exists and its visual design is finished. You keep it exactly as it looks: same tokens, same layout, same five states, same copy. Your job is to make it work.

## Files you own

- `src/drop/**` and `src/pipeline/**`, with their tests
- `src/App.tsx` and `src/main.tsx` for wiring only
- `crust.config.ts` for scope and allow values
- `README.md`, to record the limits you find

Do not change `src/ui/**` styling, and never edit anything under `vendor/`.

## Design the pipeline as testable parts

Every side effect goes through a small interface so `bun test` can run the whole pipeline with no GUI and no real files:

```ts
interface FsPort { mkdir(path: string): Promise<void>; write(path: string, bytes: Uint8Array): Promise<void> }
interface ShellPort {
  run(program: string, args: string[], cwd: string, onLine: (line: string) => void): Promise<{ exitCode: number | null; signal: string | null; stdout: string; stderr: string }>;
  kill(id: string): Promise<void>;
}
```

The real implementations call `window.crust.invoke` per P-plumbing. Tests pass fakes and assert the exact commands, in order, with the exact cwd.

## Drop reading

`webkitGetAsEntry()` gives a tree, never a path. Walk it, read each file, skip `node_modules`, `.git`, `dist`, `.next` and any file over 2 MiB, cap at 2,000 files and 200 MiB, and report what was skipped.

Materialise into `<work>/source/`, refusing any name that escapes the root: `..`, a leading `/`, a backslash, or a Windows drive prefix. One test per refusal.

## Detection

- `electron`: `package.json` names electron in dependencies or devDependencies and its `main` is a source file.
- `static`: `index.html` at the root, or one level down in a single directory.
- `unknown`: everything else, with the reason.

## Static path

Exact order from R, each step reporting `{ step, detail }` to the UI:

1. `crust init <work>/app` with cwd `<work>`.
2. Empty `<work>/app/public/`, then copy the dropped tree into it. If the drop has no `index.html` anywhere, pass the note through as a warning and still build, because R proved the build succeeds and ships a backend-only app. The UI must say "built, but it has no window" rather than "done".
3. Rewrite `app.id`, `app.name`, `app.version` in `<work>/app/crust.config.ts` from the dropped `package.json`, or from the folder name. Sanitise the id to a single path token: lowercase, letters, digits, dot and dash only. R proved an invalid id fails both doctor and build.
4. `bun install` in `<work>/app`, then `crust doctor`, then `crust build`.
5. Copy `dist/<name>.app` and `dist/<name>-<version>.dmg` when present into `<out>/<name>/`, and report the absolute path.

Before every retry, remove `<work>/app/dist`, any `dist/.crust-app-build-*` and any partial target, because R measured that a killed build leaves staging directories and a retry then fails on a non-empty target.

## Electron path

Materialise, then `crust migrate --check <dir> --json`. Exit 1 prints stderr and no JSON, so read the exit code first. Show the report: counts by verdict, and the first eight findings with file, line, and reason. The build action stays unavailable and says why, in a sentence: migrate reports and does not apply. Do not run `crust build` against an Electron project; R measured that it fails with `no crust config`.

## Config

`fs.scope` must cover wherever the user drops from, because reading a picked folder by path is how the "Choose folder…" button works. Use `/Users/jyz` and say in the README that this tool can read anything the user can, which is the price of accepting a dropped project.

`shell.cwdRoot` is `/Users/jyz/dev`. Work and output live under `/Users/jyz/dev/crust-lab-work` and `/Users/jyz/dev/crust-lab-out`.

`shell.allow` needs `bun` so install can run, and crust doctor warns that an execution-capable program un-bounds the allowlist. Keep it, and put that warning in the README as a sentence a user must read: it means the dropped project's own install scripts can run.

## Cancellation

`shell.kill`, then poll `output` until `signal` is set. Branch on `signal`, never on a numeric code, per P-plumbing. Surface the partial log rather than discarding it.

## Proof

- `bun test` over `src/pipeline` and `src/drop`, with fakes: the static sequence in order, identity sanitising, the escape refusals, the no-index warning, the Electron JSON parse and the refusal path, and the retry cleanup.
- `bunx tsc --noEmit`, `bunx vite build`.
- `bunx crust doctor` with the Vite dev server running, because the dev url check needs it.
- Never launch the app. A build and a doctor are the limit.

## Rules

- `rg`, never `grep`. `fd`, never `find`. Explicit paths.
- Never launch a GUI app, never `open -a`, never move the cursor, never take focus.
- One tree, no worktree.
- Every file you write at or under 200 lines.
- Report every factual error you find in these briefs.

DO NOT WASTE TURNS: batch every independent call in one turn, chain dependent steps, never yield between them.
