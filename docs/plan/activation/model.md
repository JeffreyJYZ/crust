# Activation, simplified

Owner report, 2026-12-11: the focus activation system is confusing for an app that ships to real
users, and the rules that decide it are spread across three mechanisms plus two workarounds.

## Target model, two worlds, no environment flags

> In production, `app.activate` decides. In a test run, `testing.activation` decides and nothing
> else does; it defaults to `on-demand` and can be set to `none` or `auto`.

1. Production: `app.activate` is the rule. `always` raises on every window create, `first` raises
   once, `never` sends no activation selector. `testing.activation` is ignored.
2. Test run (`isTestRun()`): `app.activate` is ignored entirely. `testing.activation` is the only
   input, with four values: `never` (the quietest, an AX read answers needs-activation), `on-demand`
   (the default: launches without activating and raises once on the first accessibility read that
   needs it), `inherit` (follow `app.activate`), and `always` (force activation on every window
   create whatever `app.activate` says, for a harness that wants the window fronted unconditionally).
   The old `none` and `auto` names stay accepted as aliases (`none` -> `never`, `auto` -> `inherit`).
3. No `CRUST_ALLOW_ACTIVATE`, no `NODE_ENV=production` fake, no silent override of a configured value.
4. `scripts/butter-sweep` stops faking `NODE_ENV=production` and simply relies on the test-run default
   or states `testing.activation: "on-demand"` explicitly in its probe config.
5. Restoring focus is not an app's job. Probes that activate on purpose use the existing harness
   helper; production apps never restore anything.

## Documentation

One page, `site/app/docs/guides/activation/page.mdx`: the two worlds, the precedence for each, one
sentence per mode. The config reference links to it. No mode is described in two places.

## Tests

- production truth table: mode -> behaviour
- test-run truth table: `testing.activation` x default, proving `app.activate` is ignored
- a test run with no testing key and `app.activate: "never"` still resolves `on-demand`
- the sweep sets no `NODE_ENV=production` anywhere