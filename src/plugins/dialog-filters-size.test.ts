/**
 * A filter spec once crossed into the Windows shim with no size bound. The C builder could return
 * early and leave stale filter entries for comdlg32 to read. These tests pin the TS ceiling and the
 * matching shim source; native behaviour itself is verified in Windows CI.
 */
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import {
	createDialogPlugin,
	type OpenPanelFilter,
	type OpenPanelOptions,
	type SavePanelOptions,
} from "@/plugins/dialog.ts";
import {
	DIALOG_FILTER_MAX_UNITS,
	DIALOG_FILTER_SPEC_MAX_UNITS,
	filterSpec,
} from "@/plugins/dialog-transport.ts";

const shim = await Bun.file(join(import.meta.dir, "../platform/windows/shim/48_dialog.c")).text();

function longFilters(): OpenPanelFilter[] {
	return Array.from({ length: 5 }, () => ({
		name: "n".repeat(500),
		extensions: ["e".repeat(500)],
	}));
}

/** A spec whose serialized length is exactly the accepted ceiling, with every field under 500. */
function ceilingFilters(): OpenPanelFilter[] {
	const name = "n".repeat(400);
	const ext = "e".repeat(400);
	const full = name.length + ext.length + 3; // name + "|" + "*." + ext
	const groups: OpenPanelFilter[] = [];
	let length = 0;
	while (length + full + (groups.length > 0 ? 1 : 0) <= DIALOG_FILTER_SPEC_MAX_UNITS) {
		groups.push({ name, extensions: [ext] });
		length += full + (groups.length > 1 ? 1 : 0);
	}
	const rest = DIALOG_FILTER_SPEC_MAX_UNITS - length - (groups.length > 0 ? 1 : 0);
	if (rest >= 3) {
		const tail = rest - 3;
		groups.push({
			name: "n".repeat(Math.floor(tail / 2)),
			extensions: ["e".repeat(Math.ceil(tail / 2))],
		});
	}
	return groups;
}

function spies() {
	const calls = { open: 0, save: 0 };
	const plugin = createDialogPlugin({
		async pickOpen() {
			calls.open++;
			return { paths: [] };
		},
		async pickSave() {
			calls.save++;
			return { paths: [] };
		},
	});
	return { plugin, calls };
}

describe("dialog filter size ceiling", () => {
	test("an oversized spec opens nothing and never reaches pickOpen", async () => {
		const options: OpenPanelOptions = { filters: longFilters() };
		expect(filterSpec(options.filters).length).toBeGreaterThan(DIALOG_FILTER_SPEC_MAX_UNITS);
		const { plugin, calls } = spies();
		await expect(plugin.commands.openPanel(options)).rejects.toMatchObject({
			code: "bad-request",
		});
		expect(calls.open).toBe(0);
	});

	test("an oversized spec saves nothing and never reaches pickSave", async () => {
		const options: SavePanelOptions = { filters: longFilters() };
		expect(filterSpec(options.filters).length).toBeGreaterThan(DIALOG_FILTER_SPEC_MAX_UNITS);
		const { plugin, calls } = spies();
		await expect(plugin.commands.savePanel(options)).rejects.toMatchObject({
			code: "bad-request",
		});
		expect(calls.save).toBe(0);
	});

	test("a spec at the ceiling is forwarded with its filters intact", async () => {
		const filters = ceilingFilters();
		expect(filterSpec(filters).length).toBe(DIALOG_FILTER_SPEC_MAX_UNITS);
		let seen: OpenPanelOptions | undefined;
		const plugin = createDialogPlugin({
			async pickOpen(options) {
				seen = options;
				return { paths: [] };
			},
		});
		await plugin.commands.openPanel({ filters });
		expect(seen?.filters).toEqual(filters);
	});
});

describe("Windows filter buffer source", () => {
	test("the named TS bound matches the C buffer width", () => {
		const cMax = /#define SHIM_DIALOG_FILTER_MAX (\d+)/.exec(shim)?.[1];
		expect(Number(cMax)).toBe(DIALOG_FILTER_MAX_UNITS);
	});

	test("reset clears the whole filter buffer, not just its first unit", () => {
		expect(shim).toContain("for (i = 0; i < SHIM_DIALOG_FILTER_MAX; i++) g_dlg_filter[i] = 0;");
		expect(shim).not.toContain("g_dlg_filter[0] = 0;");
	});

	test("every filter return path terminates the list through one helper", () => {
		expect(shim).toContain("static void shim_dialog_filter_end(int n) {");
		expect(shim).toContain("g_dlg_filter[n + 1] = 0;");
		expect(shim).toContain("shim_dialog_filter_end(0);");
		expect(shim.match(/shim_dialog_filter_end\(n\);/g)?.length).toBe(3);
	});
});
