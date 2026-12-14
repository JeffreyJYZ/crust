import { describe, expect, test } from "bun:test";
import { detectProject, hasIndexAnywhere } from "./detect";

describe("detect", () => {
	test("electron", () => {
		const r = detectProject(["package.json", "main.js"], JSON.stringify({ name: "x", main: "main.js", dependencies: { electron: "^1" } }));
		expect(r.kind).toBe("electron");
	});
	test("static root", () => {
		expect(detectProject(["index.html", "app.js"]).kind).toBe("static");
	});
	test("static one level", () => {
		expect(detectProject(["public/index.html"]).kind).toBe("static");
	});
	test("unknown", () => {
		expect(detectProject(["foo.txt"]).kind).toBe("unknown");
	});
	test("hasIndexAnywhere", () => {
		expect(hasIndexAnywhere(["a/index.html"])).toBe(true);
		expect(hasIndexAnywhere(["a.txt"])).toBe(false);
	});
});