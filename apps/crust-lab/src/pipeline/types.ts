import type { FsPort } from "../drop/materialise";

export interface ShellResult {
	exitCode: number | null;
	signal: string | null;
	stdout: string;
	stderr: string;
}

export interface ShellPort {
	run(program: string, args: string[], cwd: string, onLine: (line: string) => void): Promise<ShellResult>;
	kill(id: string): Promise<void>;
	output?(id: string): Promise<ShellResult>;
}

export type StepReport = { step: string; detail: string };

export interface PipelinePorts {
	fs: FsPort;
	shell: ShellPort;
}