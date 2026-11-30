/**
 * Whether a harness can reach the harness-only private SPI. The signals are already in code, not
 * invented here: `NODE_ENV=production` is refused by `snapshot.ts` and `shim-audit.ts`, and the
 * `testing` namespace exists only under `CRUST_TEST=1` (`plugins/core.ts`). A compiled binary has no
 * readable `import.meta.dir` (`/$bunfs/root`), so `existsSync` cannot see its C sources; they travel
 * as text assets instead (`snapshot-unit.ts`). Keeping the decision pure lets a suite prove every
 * shape without compiling or launching a bundle.
 */
export interface ShimSourceReach {
	production: boolean;
	/** C sources readable beside `import.meta.dir` in a source checkout. */
	onDisk: boolean;
	/** The prime C source is embedded as a text asset in a compiled binary. */
	embedded: boolean;
	/** `CRUST_TEST=1`: the gate that registers the `testing` namespace and its adapter. */
	harness: boolean;
}

/**
 * A source checkout needs its files on disk. A compiled app needs both its embedded C asset and the
 * harness gate; without `CRUST_TEST` no adapter is installed and no page can ask for the hold, so
 * that shape is genuinely shipped even when the sources are present inside the binary.
 */
export function shimSourcesAvailable(input: ShimSourceReach): boolean {
	if (input.production) return false;
	if (input.onDisk) return true;
	return input.embedded && input.harness;
}
