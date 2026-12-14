# Crust Lab

Small macOS app that wraps a project folder into a built app via the crust CLI.

## Stack

Bun, React 19, TypeScript, Vite, Tailwind CSS v4, crust v0.2.56.

## Development

```sh
bun install
bun run dev
```

## Build

```sh
bun run build
```

## States

Append `?state=idle|scanning|building|done|failed|unsupported` to the URL.

## Notes

- `fs.scope` is `/Users/jyz`: this app can read anything the user can. That is the price of accepting a dropped project.
- `shell.allow` contains `bun`, so the dropped project's own install scripts can run. That is what `crust doctor` warns about: an execution-capable program un-bounds the allowlist.
- Work lives under `/Users/jyz/dev/crust-lab-work`; output under `/Users/jyz/dev/crust-lab-out`.