/**
 * The Windows open path when a native call throws instead of returning a status. The adapter's
 * ordered-status tests live in `browser.test.ts`; this suite proves the catch releases whatever
 * the try had already allocated, using the same recording ports.
 */
import { describe, expect, test } from "bun:test";

import { windowsBrowserAdapter } from "./browser";
import { BOUNDS, FakePorts, STATE } from "./browser-fake";

describe("windows browser.open exception cleanup", () => {
	test("a throw from surface creation releases the child the try just made", () => {
		class ThrowingSurface extends FakePorts {
			surface(child: number, url: string): number {
				super.surface(child, url);
				throw new Error("surface threw");
			}
		}
		const fake = new ThrowingSurface();
		const adapter = windowsBrowserAdapter(fake);
		const answer = adapter.open({ label: "docs", url: STATE.url, bounds: BOUNDS });
		expect(answer).toMatchObject({ ok: false, code: "handler-error" });
		expect((answer as { message: string }).message).toContain("surface threw");
		expect(fake.calls).toContain("release:300");
	});

	test("a throw after registration undoes the surface as a refused handler does", () => {
		class ThrowingWatch extends FakePorts {
			watch(handle: number): boolean {
				super.watch(handle);
				throw new Error("watch threw");
			}
		}
		const fake = new ThrowingWatch();
		const adapter = windowsBrowserAdapter(fake);
		expect(adapter.open({ label: "docs", url: STATE.url, bounds: BOUNDS })).toMatchObject({
			ok: false,
			code: "handler-error",
		});
		expect(fake.calls).toContain("release:300");
		expect(adapter.state("docs")).toMatchObject({ ok: false, code: "not-found" });
	});
});
