/**
 * `crust/test`: the driver a test file imports to talk to a running test
 * session. It owns no launch, teardown, activation or focus; the
 * `crust test` command owns the process. Outside a test run it refuses by
 * name (`NotATestRunError`) before any request is built.
 */

import { type ConnectOptions, connectBridge, type TestConnection } from "./connect.ts";
import { createTestPage, type TestPage } from "./page.ts";

export {
	type ConnectOptions,
	NotATestRunError,
	readHandshake,
	TestInvokeError,
	type TestConnection,
	type TestFetch,
	type TestHandshake,
	type TestSleep,
	tokenForLabel,
} from "./connect.ts";
export {
	createTestPage,
	type DragEventOptions,
	type DragOptions,
	type EvalOptions,
	type LabelOption,
	type PageInvoker,
	type PointerModifierName,
	type PointerVerbOptions,
	type TestPage,
	type TestPageOptions,
	type WaitForTextOptions,
} from "./page.ts";

/** Connect to the running test session and return its typed page. */
export async function connectTestApp(options: ConnectOptions = {}): Promise<TestPage> {
	const connection: TestConnection = await connectBridge(options);
	return createTestPage(connection, { sleep: options.sleep });
}

/** Open the page for one window label in the running test session. */
export async function page(label?: string, options: ConnectOptions = {}): Promise<TestPage> {
	return connectTestApp({ ...options, label });
}
