import { describe, expect, test } from "bun:test";
import { join } from "node:path";

import { REFUSALS, loadProject } from "@/cli/migrate/project.ts";

const fixture = (name: string): string => join(import.meta.dir, "fixtures", name);

describe("loadProject refusals", () => {
	test("a missing package.json is refused by exact reason", async () => {
		expect(await loadProject(fixture("no-package"))).toEqual({
			kind: "refused",
			reason: REFUSALS.noPackage,
		});
	});

	test("a missing main field is refused by exact reason", async () => {
		expect(await loadProject(fixture("no-main"))).toEqual({
			kind: "refused",
			reason: REFUSALS.noMain,
		});
	});

	test("a main under a build directory is refused by exact reason", async () => {
		expect(await loadProject(fixture("build-artifact"))).toEqual({
			kind: "refused",
			reason: REFUSALS.buildArtifact,
		});
	});

	test("an existing crust config is refused by exact reason", async () => {
		expect(await loadProject(fixture("already-crust"))).toEqual({
			kind: "refused",
			reason: REFUSALS.alreadyCrust,
		});
	});

	test("electron tooling without an electron dependency or import is refused", async () => {
		expect(await loadProject(fixture("electron-tooling-only"))).toEqual({
			kind: "refused",
			reason: REFUSALS.noElectron,
		});
	});

	test("a bad target never throws", async () => {
		expect(await loadProject(fixture("does-not-exist"))).toEqual({
			kind: "refused",
			reason: REFUSALS.noPackage,
		});
	});
});

describe("loadProject classification", () => {
	test("a project with no Electron is not-electron, not a throw", async () => {
		expect(await loadProject(fixture("no-electron"))).toEqual({ kind: "not-electron" });
	});

	test("an Electron project yields its main and its sources", async () => {
		const project = await loadProject(fixture("full"));
		expect(project.kind).toBe("electron");
		if (project.kind !== "electron") return;
		expect(project.mainRel).toBe("main.js");
		expect(project.sources.map((source) => source.rel)).toEqual([
			"main.js",
			"preload.js",
			"index.html",
			"renderer.js",
		]);
		expect(project.sources.map((source) => source.role)).toEqual([
			"main",
			"preload",
			"renderer",
			"renderer",
		]);
	});

	test("a shared protocol imported from main is collected", async () => {
		const project = await loadProject(fixture("frameworks"));
		expect(project.kind).toBe("electron");
		if (project.kind !== "electron") return;
		expect(project.sources.map((source) => source.rel)).toContain("protocol.js");
	});
});
