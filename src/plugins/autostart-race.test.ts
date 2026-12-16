/**
 * A disable arriving while an enable is parked between its temp write and its rename must answer
 * enabled:false and leave the entry gone. The rename gate makes that window deterministic without
 * changing the production lock, so the test proves the ordering rather than a timing flake.
 */

import { afterAll, describe, expect, mock, test } from "bun:test";
import { join } from "node:path";

const real = await import("node:fs/promises");
const { mkdir, mkdtemp, rm, stat } = real;
const realRename = real.rename;
const realRm = real.rm;

let armed = false;
let signalRename: (() => void) | undefined;
let gateRelease: (() => void) | undefined;
let removeArmed = false;
let removeSeen = false;
let removeRelease: (() => void) | undefined;

const gatedRename: typeof realRename = async (...args) => {
	if (!armed) return await realRename(...args);
	signalRename?.();
	await new Promise<void>((resolve) => {
		gateRelease = resolve;
	});
	return await realRename(...args);
};

const gatedRm: typeof realRm = async (...args) => {
	if (!removeArmed) return await realRm(...args);
	removeSeen = true;
	await new Promise<void>((resolve) => {
		removeRelease = resolve;
	});
	return await realRm(...args);
};

function releaseGate(): void {
	armed = false;
	gateRelease?.();
	gateRelease = undefined;
}

function releaseRemove(): void {
	removeArmed = false;
	removeRelease?.();
	removeRelease = undefined;
}

mock.module("node:fs/promises", () => ({ ...real, rename: gatedRename, rm: gatedRm }));

const { createAutostartPlugin } = await import("@/plugins/autostart");

const ID = "land.jyz.example";
const TEMP_ROOT = "/private/var/folders/mv/nj8xwzr10psf34t9m8dsxhwc0000gn/T/opencode";

async function scratch(): Promise<string> {
	return await mkdtemp(join(TEMP_ROOT, "crust-autostart-race-"));
}

type AutostartResult = {
	ok: boolean;
	enabled?: boolean;
	path?: string;
	code?: string;
	message?: string;
};

async function call(
	plugin: ReturnType<typeof createAutostartPlugin>,
	name: string,
	args?: unknown,
): Promise<AutostartResult> {
	const table = plugin.commands as Record<string, (input?: unknown) => Promise<AutostartResult>>;
	const handler = table[name];
	if (handler === undefined) throw new Error(`no command ${name}`);
	return await handler(args);
}

async function present(path: string): Promise<boolean> {
	return await stat(path).then(
		() => true,
		() => false,
	);
}

afterAll(() => mock.restore());

describe("autostart enable/disable interleaving", () => {
	test("a disable during enable's temp-write window leaves the entry removed", async () => {
		const home = await scratch();
		try {
			const app = join(home, "Example.app");
			await mkdir(app, { recursive: true });
			const plugin = createAutostartPlugin({ home, bundleId: ID, platform: "darwin" });
			const target = join(home, "Library", "LaunchAgents", `${ID}.plist`);
			const reached = new Promise<void>((resolve) => {
				signalRename = resolve;
			});
			removeSeen = false;
			removeArmed = true;
			armed = true;
			try {
				const enableP = call(plugin, "enable", { appPath: app });
				await reached;
				const disableP = call(plugin, "disable");
				let disabled: AutostartResult;
				if (removeSeen) {
					// An unlocked remove reached the gate while the write was parked, so let it
					// verify against an absent target before the rename lands.
					releaseRemove();
					disabled = await disableP;
					releaseGate();
				} else {
					// A locked remove waits for the write, so land the rename first.
					releaseGate();
					releaseRemove();
					disabled = await disableP;
				}
				await enableP;
				expect(disabled).toMatchObject({ ok: true, enabled: false });
				expect(await present(target)).toBe(false);
				expect(await call(plugin, "isEnabled")).toMatchObject({ ok: true, enabled: false });
			} finally {
				releaseGate();
				releaseRemove();
			}
		} finally {
			await rm(home, { recursive: true, force: true });
		}
	}, 10000);

	test("a sequential enable then disable leaves the entry removed", async () => {
		const home = await scratch();
		armed = false;
		removeArmed = false;
		try {
			const app = join(home, "Example.app");
			await mkdir(app, { recursive: true });
			const plugin = createAutostartPlugin({ home, bundleId: ID, platform: "darwin" });
			const target = join(home, "Library", "LaunchAgents", `${ID}.plist`);
			expect(await call(plugin, "enable", { appPath: app })).toMatchObject({
				ok: true,
				enabled: true,
			});
			expect(await call(plugin, "disable")).toMatchObject({ ok: true, enabled: false });
			expect(await present(target)).toBe(false);
		} finally {
			await rm(home, { recursive: true, force: true });
		}
	}, 10000);
});
