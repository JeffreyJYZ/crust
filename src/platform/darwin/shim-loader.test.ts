/**
 * The lookup contract, without a shipped artefact: order, loud failure on a
 * present-but-broken file, and the unchanged TinyCC path when nothing exists.
 */
import { expect, test } from "bun:test";
import {
	loadShim,
	shimCandidates,
	shimName,
	shimOrigin,
	type ShimEnv,
	type ShimLoader,
} from "./shim-loader.ts";
import type { Shim } from "./shim-symbols.ts";

const DARWIN: ShimEnv = {
	execPath: "/Applications/Demo.app/Contents/MacOS/demo",
	platform: "darwin",
	arch: "arm64",
	cwd: "/work/demo",
	packageRoot: "/pkg/crust",
};
const LINUX: ShimEnv = {
	execPath: "/opt/demo/crust-app",
	platform: "linux",
	arch: "x64",
	cwd: "/work/demo",
	packageRoot: "/pkg/crust",
};
const BUNDLE = "/Applications/Demo.app/Contents/Frameworks/libcrust-shim-darwin-arm64.dylib";
const DIST = "/work/demo/dist/native/libcrust-shim-darwin-arm64.dylib";
const FRAMEWORK = "/pkg/crust/dist/native/libcrust-shim-darwin-arm64.dylib";
const STUB = { symbols: {} } as unknown as Shim;

interface Recorder {
	loader: ShimLoader;
	calls: string[];
}

/** A loader whose decisions are all observable and which never touches disk. */
function fake(exists: (path: string) => boolean, open?: (path: string) => Shim): Recorder {
	const calls: string[] = [];
	return {
		calls,
		loader: {
			exists: (path) => {
				calls.push(`exists ${path}`);
				return exists(path);
			},
			open: (path) => {
				calls.push(`open ${path}`);
				return open ? open(path) : STUB;
			},
			compile: () => {
				calls.push("compile");
				return STUB;
			},
		},
	};
}

test("artefact name comes from platform and arch tokens", () => {
	expect(shimName("darwin", "arm64")).toBe("libcrust-shim-darwin-arm64.dylib");
	expect(shimName("darwin", "x64")).toBe("libcrust-shim-darwin-x64.dylib");
	expect(shimName("linux", "arm64")).toBe("libcrust-shim-linux-arm64.so");
	expect(shimName("linux", "x64")).toBe("libcrust-shim-linux-x64.so");
});

test("bundle Frameworks path is probed before dist/native", () => {
	expect(shimCandidates(DARWIN)).toEqual([
		{ path: BUNDLE, source: "bundle" },
		{ path: DIST, source: "dist" },
		{ path: FRAMEWORK, source: "framework" },
	]);
});

test("a flat linux binary looks for the .so beside itself", () => {
	expect(shimCandidates(LINUX)).toEqual([
		{ path: "/opt/demo/libcrust-shim-linux-x64.so", source: "bundle" },
		{ path: "/work/demo/dist/native/libcrust-shim-linux-x64.so", source: "dist" },
		{ path: "/pkg/crust/dist/native/libcrust-shim-linux-x64.so", source: "framework" },
	]);
});

test("bundle wins over dist and is never followed by a compile", () => {
	const recorder = fake((path) => path === BUNDLE || path === DIST);
	const result = loadShim(recorder.loader, DARWIN);
	expect(result.origin).toBe("bundle");
	expect(result.path).toBe(BUNDLE);
	expect(result.shim).toBe(STUB);
	expect(recorder.calls).toEqual([`exists ${BUNDLE}`, `open ${BUNDLE}`]);
});

test("dist/native is used when no bundle file exists", () => {
	const recorder = fake((path) => path === DIST);
	const result = loadShim(recorder.loader, DARWIN);
	expect(result.origin).toBe("dist");
	expect(result.path).toBe(DIST);
	expect(recorder.calls).toEqual([`exists ${BUNDLE}`, `exists ${DIST}`, `open ${DIST}`]);
});

test("the framework's own library is used when neither bundle nor dist has one", () => {
	const recorder = fake((path) => path === FRAMEWORK);
	const result = loadShim(recorder.loader, DARWIN);
	expect(result.origin).toBe("framework");
	expect(result.path).toBe(FRAMEWORK);
	expect(recorder.calls).toEqual([
		`exists ${BUNDLE}`,
		`exists ${DIST}`,
		`exists ${FRAMEWORK}`,
		`open ${FRAMEWORK}`,
	]);
});

test("no artefact anywhere takes the TinyCC path", () => {
	const recorder = fake(() => false);
	const result = loadShim(recorder.loader, DARWIN);
	expect(result.origin).toBe("compile");
	expect(result.path).toBeUndefined();
	expect(result.shim).toBe(STUB);
	expect(recorder.calls).toEqual([
		`exists ${BUNDLE}`,
		`exists ${DIST}`,
		`exists ${FRAMEWORK}`,
		"compile",
	]);
});

test("present-but-broken bundle throws naming the path, never compiles", () => {
	const recorder = fake(
		() => true,
		() => {
			throw new Error("bad image");
		},
	);
	expect(() => loadShim(recorder.loader, DARWIN)).toThrow(BUNDLE);
	expect(() => loadShim(recorder.loader, DARWIN)).toThrow(/bad image/);
	expect(recorder.calls).not.toContain("compile");
});

test("present-but-broken dist artefact throws instead of compiling", () => {
	const recorder = fake(
		(path) => path === DIST,
		() => {
			throw new Error("missing symbol");
		},
	);
	expect(() => loadShim(recorder.loader, DARWIN)).toThrow(DIST);
	expect(recorder.calls).not.toContain("compile");
});

test("shimOrigin reports the compiled route with its duration", () => {
	loadShim(fake(() => false).loader, DARWIN);
	expect(shimOrigin().kind).toBe("compiled");
	expect(shimOrigin().durationMs).toBeGreaterThanOrEqual(0);
});

test("shimOrigin reports the shipped path when a file wins", () => {
	loadShim(fake((path) => path === BUNDLE).loader, DARWIN);
	expect(shimOrigin()).toMatchObject({ kind: "bundle", path: BUNDLE });
});
