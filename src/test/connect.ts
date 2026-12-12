/**
 * Connect to a running test session: gate first, handshake second, then
 * poll the bridge until it answers. The gate is the predicate the
 * `testing` namespace registers under, `CRUST_TEST === "1"` (canonical:
 * `testingEnabled` in `src/plugins/core.ts`), written locally so importing
 * `crust/test` never pulls the core plugin set in. Without the gate, or
 * without a handshake, this throws `NotATestRunError` before any request
 * is built. Launch, teardown, activation and focus belong to the command.
 */

import { readFileSync } from "node:fs";
import { devHandshakePath, DEV_HANDSHAKE_FILE_VAR } from "../dev-handshake-path.ts";
import { NotATestRunError, TestInvokeError } from "./errors.ts";
import {
	createConnection,
	type TestConnection,
	type TestFetch,
	type TestSleep,
} from "./transport.ts";

export type { TestConnection, TestFetch, TestSleep } from "./transport.ts";
export { NotATestRunError, TestInvokeError } from "./errors.ts";

export interface ConnectOptions {
	/** Window label to drive. Default: `main`, else the first token in the handshake. */
	label?: string;
	/** Project directory the handshake path is derived from. Default: `process.cwd()`. */
	cwd?: string;
	/** Environment for the gate and `CRUST_DEV_FILE`. Default: `process.env`. */
	env?: Record<string, string | undefined>;
	/** Transport override, for unit tests. Default: global `fetch`. */
	fetch?: TestFetch;
	/** Sleep override for the polls. Default: a real timer. */
	sleep?: TestSleep;
	/** Whole connect deadline in milliseconds. Default: 30000. */
	timeoutMs?: number;
	/** Poll interval in milliseconds. Default: 50. */
	pollMs?: number;
	/** Explicit handshake path. Default: `CRUST_DEV_FILE`, else `devHandshakePath(cwd)`. */
	handshakePath?: string;
}

/** What the runtime publishes at bridge bind: one document token per window label. */
export interface TestHandshake {
	url: string;
	token?: string;
	tokens?: Record<string, string>;
}

const realSleep: TestSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Read and validate one handshake file. Any failure reads as "no handshake yet". */
export function readHandshake(path: string): TestHandshake | undefined {
	let parsed: unknown;
	try {
		parsed = JSON.parse(readFileSync(path, "utf8"));
	} catch {
		return undefined;
	}
	if (typeof parsed !== "object" || parsed === null) return undefined;
	const handshake = parsed as TestHandshake;
	if (typeof handshake.url !== "string" || handshake.url.trim() === "") return undefined;
	return handshake;
}

/**
 * The token for one label. An explicit label never falls back to another
 * window's token: that token is the other window's authority, so a missing
 * entry is a refusal, not a substitution.
 */
export function tokenForLabel(
	handshake: TestHandshake,
	label: string | undefined,
): string | undefined {
	const tokens = handshake.tokens ?? {};
	if (label !== undefined) return tokens[label];
	return tokens.main ?? Object.values(tokens)[0] ?? handshake.token;
}

/**
 * Poll the accessors until `ready` answers or the deadline passes. A
 * non-`undefined` answer ends the poll; the last reading is used for the
 * refusal message.
 */
async function pollUntil<T>(
	deadline: number,
	pollMs: number,
	sleep: TestSleep,
	attempt: () => Promise<T | undefined>,
): Promise<T | undefined> {
	for (;;) {
		const answer = await attempt();
		if (answer !== undefined) return answer;
		if (Date.now() >= deadline) return undefined;
		await sleep(pollMs);
	}
}

/** Connect to the running test session. Any parsed bridge answer ends the readiness poll. */
export async function connectBridge(options: ConnectOptions = {}): Promise<TestConnection> {
	const env = options.env ?? process.env;
	if (env.CRUST_TEST !== "1") {
		throw new NotATestRunError(
			"crust: this process was not started by the test command, so there is no test " +
				"session to drive (CRUST_TEST is not set); run the app under `crust test`",
		);
	}
	const timeoutMs = options.timeoutMs ?? 30000;
	const pollMs = options.pollMs ?? 50;
	const sleep = options.sleep ?? realSleep;
	const fetchImpl = options.fetch ?? ((input, init) => fetch(input, init));
	const handshakePath =
		options.handshakePath ??
		env[DEV_HANDSHAKE_FILE_VAR]?.trim() ??
		devHandshakePath(options.cwd ?? process.cwd());
	const deadline = Date.now() + timeoutMs;

	const found = await pollUntil(deadline, pollMs, sleep, async () => {
		const handshake = readHandshake(handshakePath);
		if (handshake === undefined) return undefined;
		const token = tokenForLabel(handshake, options.label);
		return token === undefined || token === "" ? undefined : { handshake, token };
	});
	if (found === undefined) {
		const handshake = readHandshake(handshakePath);
		throw new NotATestRunError(
			handshake === undefined
				? `crust: this run was not started by the test command: no bridge handshake at ${handshakePath}, so there is no test session to drive`
				: `crust: this run was not started by the test command for window "${options.label ?? "main"}": the handshake at ${handshakePath} carries no token for that label`,
		);
	}

	const tokens: Record<string, string> = { ...(found.handshake.tokens ?? {}) };
	const label =
		options.label ?? (tokens.main !== undefined ? "main" : (Object.keys(tokens)[0] ?? "main"));
	if (tokens[label] === undefined) tokens[label] = found.token;
	const connection = createConnection({
		url: found.handshake.url,
		tokens,
		label,
		token: found.token,
		fetch: fetchImpl,
	});

	// Transport failures (the bridge is still binding) retry to the deadline.
	// A parsed refusal is an answer: the bridge is up, and its typed failures
	// belong to the caller's first real invoke, not to connect.
	let lastTransport: string | undefined;
	const ready = await pollUntil(deadline, pollMs, sleep, async () => {
		try {
			await connection.invoke("testing", "console", { label });
			return true;
		} catch (error) {
			if (error instanceof TestInvokeError) return true;
			lastTransport = error instanceof Error ? error.message : String(error);
			return undefined;
		}
	});
	if (ready === undefined) {
		throw new Error(
			`crust: bridge at ${connection.url} never answered in ${timeoutMs} ms: ${lastTransport ?? "no answer"}`,
		);
	}
	return connection;
}
