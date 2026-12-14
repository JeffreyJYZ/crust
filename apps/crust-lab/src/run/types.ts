export type LabState = "idle" | "scanning" | "building" | "done" | "failed" | "unsupported";

export interface ElectronReport {
	counts: Record<string, number>;
	findings: { file: string; line: number; reason: string }[];
}

/** The dev-only global the driven test reaches: a path in, the pipeline out. */
export interface SeamWindow extends Window {
	__crustLabRun?: (path: string) => Promise<void>;
}
