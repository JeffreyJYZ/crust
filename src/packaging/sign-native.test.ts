/**
 * The entitlement is a capability granted to the whole process. An app that ships a
 * compiled dylib never writes machine code into unsigned memory at launch, so it must
 * not carry the TinyCC exception — and the library must be signed before the bundle
 * seals it. Fake `codesign` argv plus the real plist bytes prove both without a cert.
 */
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { shimLibraryName } from "./native";
import { hardenedEntitlements, signApp } from "./sign";

const IDENTITY = "Developer ID Application: Crust (ABCDE12345)";
const UNSIGNED = "com.apple.security.cs.allow-unsigned-executable-memory";

function recorder() {
	const calls: string[][] = [];
	const plists: string[] = [];
	const exec = async (args: string[]): Promise<void> => {
		const at = args.indexOf("--entitlements");
		if (at >= 0) plists.push(await Bun.file(args[at + 1] ?? "").text());
		calls.push(args);
	};
	return { calls, plists, exec };
}

/** A bundle with a real Frameworks directory, so detection is exercised too. */
function bundleWithLibrary(): { appPath: string; library: string; cleanup(): void } {
	const root = mkdtempSync(join(tmpdir(), "crust-sign-native-"));
	const appPath = join(root, "Crust.app");
	const dir = join(appPath, "Contents", "Frameworks");
	mkdirSync(dir, { recursive: true });
	const name = shimLibraryName("darwin", "arm64");
	if (!name) throw new Error("arm64 dylib name missing");
	const library = join(dir, name);
	writeFileSync(library, "not a real Mach-O; codesign is faked here");
	return { appPath, library, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

describe("prebuilt shim signing", () => {
	test("both entitlement directions are explicit", () => {
		const compiled = hardenedEntitlements({ unsignedExecutableMemory: true });
		const prebuilt = hardenedEntitlements({ unsignedExecutableMemory: false });
		expect(compiled).toContain(UNSIGNED);
		expect(compiled).toContain("com.apple.security.cs.allow-jit");
		expect(prebuilt).not.toContain(UNSIGNED);
		expect(prebuilt).toContain("com.apple.security.cs.allow-jit");
		expect(prebuilt).toContain("<true/>");
		expect(prebuilt.match(/<dict>/g)?.length).toBe(1);
	});

	test("a TinyCC build seals the unsigned-memory exception", async () => {
		const fake = recorder();
		await signApp({
			appPath: "/dist/Crust.app",
			mode: "developer-id",
			identity: IDENTITY,
			hardenedRuntime: true,
			exec: fake.exec,
		});
		expect(fake.plists).toHaveLength(1);
		expect(fake.plists[0]).toContain(UNSIGNED);
		expect(fake.calls.map((argv) => argv.at(-1))).toEqual(["/dist/Crust.app"]);
	});

	test("a bundled dylib is signed first and drops the exception", async () => {
		const bundle = bundleWithLibrary();
		try {
			const fake = recorder();
			await signApp({
				appPath: bundle.appPath,
				mode: "developer-id",
				identity: IDENTITY,
				hardenedRuntime: true,
				exec: fake.exec,
			});
			expect(fake.calls.map((argv) => argv.at(-1))).toEqual([bundle.library, bundle.appPath]);
			for (const argv of fake.calls) {
				expect(argv).toContain(IDENTITY);
				expect(argv).toContain("--options");
				expect(argv).toContain("runtime");
			}
			expect(fake.plists).toHaveLength(2);
			expect(fake.plists.every((plist) => !plist.includes(UNSIGNED))).toBe(true);
		} finally {
			bundle.cleanup();
		}
	});

	test("ad-hoc signs the library with the app's ad-hoc identity", async () => {
		const bundle = bundleWithLibrary();
		try {
			const fake = recorder();
			await signApp({ appPath: bundle.appPath, exec: fake.exec });
			expect(fake.calls.map((argv) => argv.at(-1))).toEqual([bundle.library, bundle.appPath]);
			for (const argv of fake.calls) {
				expect(argv).toContain("-");
				expect(argv).toContain("--timestamp=none");
				expect(argv.some((part) => part === "--entitlements")).toBe(false);
			}
		} finally {
			bundle.cleanup();
		}
	});

	test("an explicit compiledAtLaunch wins over an absent Frameworks dir", async () => {
		const fake = recorder();
		await signApp({
			appPath: "/dist/Crust.app",
			mode: "developer-id",
			identity: IDENTITY,
			hardenedRuntime: true,
			compiledAtLaunch: false,
			exec: fake.exec,
		});
		expect(fake.plists[0]).not.toContain(UNSIGNED);
	});
});
