/** The two named refusals a `crust/test` client raises: not a test run, and a bridge refusal. */

/** Outside a run the test command started: no `CRUST_TEST=1`, or no handshake. */
export class NotATestRunError extends Error {
	readonly code = "not-a-test-run";
	constructor(message: string) {
		super(message);
		this.name = "NotATestRunError";
	}
}

/** A bridge answer, rebuilt with the plugin's own code and message. */
export class TestInvokeError extends Error {
	readonly code: string;
	readonly status: number;
	readonly requires?: string;
	constructor(code: string, message: string, status: number, requires?: string) {
		super(message);
		this.name = "TestInvokeError";
		this.code = code;
		this.status = status;
		if (requires !== undefined) this.requires = requires;
	}
}
