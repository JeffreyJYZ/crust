# Crust Lab

Small macOS app that wraps a project folder into a built app via the crust CLI.

## Stack

Bun, React 19, TypeScript, Vite, Tailwind CSS v4, crust v0.2.57.

## Development

```sh
bun install
bun run dev
```

## Testing

- `bun test`: the pipeline and drop unit tests.
- `bun run e2e`: the pipeline against real commands, headless.
- `bun run test:drive`: the app itself, driven in a real window by `crust test`; it builds `test/fixtures/tiny-static` through the drop zone's own pipeline, proves the drag-over ring with real drag events, refuses a plain file drop, and asserts the done state through the DOM.

`bun check` covers `src` and `vendor`. It deliberately does not include `main.ts` or the config files, because crust ships its own TypeScript source and type-checking that from a consumer produces hundreds of errors inside the framework. Those files are checked by `crust doctor` and `crust build` at runtime instead. A Finder folder drag is the one gesture no test can perform, since no browser API constructs a directory entry.

## Build

```sh
bun run build
```

## States

Append `?state=idle|scanning|building|done|failed|unsupported` to the URL.

## Notes

- `fs.scope` is `/Users/jyz`: this app can read anything the user can. That is the price of accepting a dropped project.
- `shell.allow` contains `bun`, so the dropped project's own install scripts can run. That is what `crust doctor` warns about: an execution-capable program un-bounds the allowlist.
- Work lives under `.work/` and output under `.out/`, both inside the app and gitignored.