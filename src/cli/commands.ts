/** The command table. `usage.ts` lists the same names, and `commands.test.ts` holds the two in step. */

import { build } from "./build.ts";
import { dev } from "./dev.ts";
import { doctor } from "./doctor.ts";
import { init } from "./init.ts";
import { migrate } from "./migrate/index.ts";
import { workflow } from "./workflow.ts";
import { packageCommand } from "./package.ts";
import { testCommand } from "./test/command.ts";
import type { CliOptions } from "./util.ts";
import { wrap } from "./wrap.ts";

/** Every command: the shared options plus the positional, in a process exit code out. */
export type Handler = (options: CliOptions) => Promise<number>;

export const COMMANDS = {
	init,
	wrap,
	dev,
	build,
	package: packageCommand,
	doctor,
	test: testCommand,
	migrate,
	workflow,
} as const satisfies Record<string, Handler>;

export type CommandName = keyof typeof COMMANDS;

export function isCommand(name: string): name is CommandName {
	return Object.hasOwn(COMMANDS, name);
}
