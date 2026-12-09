# 19: the shim load split, and what the 4.77 ms span actually is

This record settles where crust's largest named startup phase goes. The suspicion under test was that resolving the shim symbol table dominates the phase table's 4.77 ms shim load, and that deferring most symbols would cut it. The measurement refutes that, and correcting the mark reading matters more than the split itself.

## The symbol count

- The main shim table in `src/platform/darwin/shim-instance.ts` declares 93 symbols. The figure 176 is every native unit together, as `build:native` reports when it checks the one prebuilt library against all unit tables.
- Fresh bun process per sample, 12 interleaved rounds against the 115,664 byte library: `dlopen` with 1 symbol costs about 3.29 ms, with 30 symbols about 3.22 ms, with all 93 about 3.41 ms. Resolving the whole table costs about 0.3 ms against a floor of one symbol, and Bun refuses an empty table, so one symbol is the floor.
- A C probe agrees: a trivial library `dlopen`s in 0.10 ms and one `dlsym` costs 0.001 ms, so the cost is mapping and initialising the library and its frameworks, not looking symbols up.
- Lazy loading through libSystem was probed as an alternative: `dlopen` there with `RTLD_LAZY`, then `dlsym` plus `CFunction` per symbol, measured no better than Bun `dlopen` at every table size (about 3.9 ms total for 93, with 0.32 ms of resolving inside it). There is no cheaper door into the same library.

## The correction: the 4.77 ms span is not the dlopen

- Inside the harness the whole shim load records 0.29 to 0.76 ms, because the frameworks are already resident by the time the shim binds. A cold first `dlopen` in a bare bun process costs about 3.5 ms, and that number is framework loading, which the bare floor arm pays anyway.
- Checking a committed sample: `shimLoaded` sits at 0.00 ms and `appLoadEntered` at 4.64 ms. The constructor stamp for the shim load is the origin itself, and the next mark lands 4.64 ms later, so the span the phase table called "shim load 4.77" is TypeScript evaluation between the shim load and the app entry, not the library mapping. This correction is the most valuable thing here: the largest crust-owned phase was never the dylib, and any work aimed at the dylib was aimed at the wrong span.
- The phase table in `17-startup-objective.md` is therefore misread wherever it attributes that span to the shim. The library load sits at the origin and costs, in harness context, well under a millisecond.

## The rejected change, described so nobody rebuilds it

- A lazy-resolution variant was implemented on branch `perf/startup-dlsym` and measured at 0.1 to 0.3 ms of benefit. It is not being merged because the benefit is inside the noise floor this harness already has, and the complexity buys nothing measurable.
- Its mechanics, for the record: 46 eager symbols of 93 bind at `dlopen` (the 36 measured as called before the first page report, plus startup marks and config-gated creation calls), and the other 47 bind on first call through a per-symbol one-symbol `dlopen` costing 0.021 to 0.074 ms each, swapping to the real function afterwards and recording the cost.
- Failure behaviour was preserved in that variant: a missing eager symbol still refused the launch at open with its path named, a missing deferred symbol refused its first call with the same named message, the TinyCC compile path still took the full table, and per-unit loading was untouched so its fallback behaved as before. None of that was enough to justify 0.1 to 0.3 ms.

## The harness runs are unusable, recorded as such

- Three primed runs with the rejected change applied read app overhead p50 at 17.99, 21.09 and 25.77 ms, at load 6.7 to 7.2. All three are contaminated, so they are recorded as unusable rather than as evidence: they neither credit the change nor convict it, and no reading in this document rests on them.

## What this leaves

- Crust's own phases are TypeScript evaluation at about 4.6 ms, window-setup preparation 2.67 ms, menu install 1.88 ms, content-world token 0.16 ms and request preparation 0.03 ms.
- Every larger span is shared platform work: window and webview creation, page load and first frame, which the bare floor arm pays in the same currencies.
- The next millisecond is therefore in TypeScript evaluation between the shim load and the app entry, the span mislabelled as shim load, not in the symbol table and not in the library.
