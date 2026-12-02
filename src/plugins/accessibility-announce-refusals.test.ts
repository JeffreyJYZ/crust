/**
 * `crust:accessibility`'s platform refusals: Linux names `gtk_widget_announce` and GTK 3, Windows refuses
 * `EVENT_OBJECT_LIVEREGIONCHANGED` as not an announcement, and only macOS claims a real surface. Split
 * from `accessibility-announce.test.ts` for the line cap.
 */

import { describe, expect, test } from "bun:test";

import {
	accessibilityNeed,
	createAccessibilityPlugin,
	hasAnnouncement,
} from "@/plugins/accessibility.ts";
import { type AccessibilityAdapter, AX_STATUS } from "@/plugins/accessibility-types.ts";
import { isNotImplemented } from "@/plugins/define.ts";

describe("platforms with no announcement surface refuse by name", () => {
	test("Linux names gtk_widget_announce and GTK 3 as the reason", async () => {
		const answer = await accessibilityOnLinux().commands.announce({
			text: "Hi",
		});
		expect(isNotImplemented(answer)).toBe(true);
		const message = (answer as { message: string }).message;
		expect(message).toContain("gtk_widget_announce");
		expect(message).toContain("GTK 3");
	});

	test("Windows refuses EVENT_OBJECT_LIVEREGIONCHANGED as not an announcement", () => {
		const need = accessibilityNeed("announce", "win32");
		expect(need.requires).toContain("EVENT_OBJECT_LIVEREGIONCHANGED");
		expect(need.reason).toContain("not a request to speak");
	});

	test("only macOS claims a real announcement surface", () => {
		expect(hasAnnouncement("darwin")).toBe(true);
		expect(hasAnnouncement("linux")).toBe(false);
		expect(hasAnnouncement("win32")).toBe(false);
	});

	test("an adapter without the method answers not-implemented naming the call", async () => {
		const adapter: AccessibilityAdapter = {
			trusted: () => true,
			prompt: () => true,
			elementCount: () => ({
				count: 0,
				status: AX_STATUS.counted,
				reason: "",
			}),
		};
		const answer = await createAccessibilityPlugin(adapter, {
			platform: "linux",
		}).commands.focus(undefined);
		expect(isNotImplemented(answer)).toBe(true);
		expect(answer).toMatchObject({ requires: "gtk_widget_grab_focus" });
	});
});

/** A Linux plugin with no adapter: the shape a non-macOS launch actually has. */
function accessibilityOnLinux() {
	return createAccessibilityPlugin(undefined, { platform: "linux" });
}
