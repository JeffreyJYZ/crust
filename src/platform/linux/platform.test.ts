import { describe, expect, test } from "bun:test";

import { fakeBackend } from "./fake-backend.ts";
import { LinuxPlatform } from "./index.ts";

describe("start", () => {
	test("loads the runtime once and registers no URI scheme", async () => {
		const { backend, calls } = fakeBackend();
		const platform = new LinuxPlatform(backend);
		await platform.start();
		await platform.start();
		expect(calls.load).toBe(1);
	});

	test("a missing library rejects with the preflight text and stays retryable", async () => {
		const missing = "libgtk-3.so.0 not loadable (gtk_init_check unresolved)";
		const { backend, calls } = fakeBackend({
			load() {
				calls.load++;
				throw new Error(missing);
			},
		});
		const platform = new LinuxPlatform(backend);
		await expect(platform.start()).rejects.toThrow("libgtk-3.so.0 not loadable");
		// Nothing was created, and a second attempt re-runs the load rather than
		// reporting a started platform that has no GTK behind it.
		expect(calls.urls).toHaveLength(0);
		await expect(platform.start()).rejects.toThrow(missing);
		expect(calls.load).toBe(2);
	});
});

describe("createWindow and window", () => {
	test("tracks a window and finds it by label", () => {
		const { backend } = fakeBackend();
		const platform = new LinuxPlatform(backend);
		const handle = platform.createWindow({ label: "main", url: "http://127.0.0.1:1234/" });
		expect(handle).toEqual({ label: "main" });
		expect(platform.window("main")).toEqual({ label: "main" });
	});

	test("returns undefined for an unknown label", () => {
		const { backend } = fakeBackend();
		const platform = new LinuxPlatform(backend);
		expect(platform.window("nope")).toBeUndefined();
	});

	test("prunes a window once GTK no longer holds it", () => {
		const { backend, close } = fakeBackend();
		const platform = new LinuxPlatform(backend);
		platform.createWindow({ label: "main", url: "http://127.0.0.1:1234/" });
		close(100n);
		expect(platform.window("main")).toBeUndefined();
		// Pruned means gone: the next lookup has nothing left to re-test.
		expect(platform.window("main")).toBeUndefined();
	});

	test("refuses an empty label and a duplicate one", () => {
		const { backend } = fakeBackend();
		const platform = new LinuxPlatform(backend);
		expect(() => platform.createWindow({ label: "" })).toThrow("label must not be empty");
		platform.createWindow({ label: "main", url: "http://127.0.0.1:1234/" });
		expect(() => platform.createWindow({ label: "main" })).toThrow("already exists");
	});

	test("passes an absolute URL through and turns a relative one into about:blank", () => {
		const { backend, calls } = fakeBackend();
		const platform = new LinuxPlatform(backend);
		platform.createWindow({ label: "one", url: "http://127.0.0.1:9/app" });
		platform.createWindow({ label: "two", url: "/settings" });
		platform.createWindow({ label: "three" });
		expect(calls.urls).toEqual(["http://127.0.0.1:9/app", "about:blank", "about:blank"]);
	});
});

describe("destroy", () => {
	test("closes main, removes its label and leaves the other window open", () => {
		const { backend, calls } = fakeBackend();
		const platform = new LinuxPlatform(backend);
		platform.createWindow({ label: "main", url: "http://127.0.0.1:1234/" });
		platform.createWindow({ label: "other", url: "http://127.0.0.1:1234/" });
		platform.destroy("main");
		expect(calls.destroyed).toEqual([100n]); // only main reached GTK
		expect(platform.window("main")).toBeUndefined();
		expect(platform.window("other")).toEqual({ label: "other" });
		expect(platform.windowLabels()).toEqual(["other"]);
		// A second call is a no-op: no second native destroy, no throw.
		platform.destroy("main");
		expect(calls.destroyed).toEqual([100n]);
	});

	test("quit closes every open window before ending the process", () => {
		const { backend, calls } = fakeBackend();
		const platform = new LinuxPlatform(backend);
		platform.createWindow({ label: "one", url: "http://127.0.0.1:1234/" });
		platform.createWindow({ label: "two", url: "http://127.0.0.1:1234/" });
		platform.quit();
		expect(calls.destroyed).toEqual([100n, 101n]);
		expect(platform.window("one")).toBeUndefined();
		expect(platform.window("two")).toBeUndefined();
	});
});

describe("quit", () => {
	test("stops the pump and ends the process exactly once", () => {
		const { backend, calls } = fakeBackend();
		const platform = new LinuxPlatform(backend);
		platform.pump(5);
		platform.quit();
		platform.quit();
		expect(calls.quit).toBe(1);
		expect(platform.pumping).toBe(false);
	});
});
