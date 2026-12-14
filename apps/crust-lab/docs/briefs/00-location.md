# Location correction

This app lives at `~/dev/crust/apps/crust-lab`, inside the crust repository, because it is crust's own demo app and each project keeps its own apps.

Every `~/dev/apps/crust-lab` path in the other briefs in this directory is void; read them as `~/dev/crust/apps/crust-lab`.

Why `apps/` rather than `examples/`: the 200-line cap, the focus scan and the test roots walk `src`, `scripts`, `examples`, `site` and `templates`, and the vendored liquid-glass kit is thousands of lines that must be copied verbatim from upstream. `apps/` sits outside those scan roots, so the kit cannot red crust's gate, while the app still carries its own `tsc`, `vite build` and `crust doctor` proof.

The app is committed with crust. Its `dist/` and `node_modules/` are ignored.
