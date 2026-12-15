/** The probe's C source and its verified path, split so importing it cannot start a window. */
import { materialiseNativeSource } from "@/native-source.ts";
import probeSource from "./shim/network_probe.c" with { type: "text" };

export const networkProbeSource = probeSource;

/** Verified path for the bundled probe source; the same call network-probe.ts makes. */
export function networkProbeSourcePath(dir?: string): string {
	return materialiseNativeSource("crust-network-probe", networkProbeSource, dir);
}
