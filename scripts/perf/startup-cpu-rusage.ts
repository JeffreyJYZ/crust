/** Canonical implementation lives under `src/cli/perf/`; scripts import from src. */
export {
	type CpuMark,
	type CpuTime,
	makeRusageReader,
	type RusageSymbols,
	selfCpuMark,
} from "../../src/cli/perf/cpu-rusage.ts";
