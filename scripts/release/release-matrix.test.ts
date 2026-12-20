/**
 * The release matrix must keep every leg on a host that IS its target. Bun 1.5 compiles with
 * real AOT, AOT cannot cross-compile, and a mismatched runner fails at compile time instead
 * of shipping an asset, so a future edit that puts a leg back on a foreign runner has to fail
 * here, not in a release build. Also pins the per-leg proof steps: each leg builds its shim,
 * builds its binary, proves it and attaches exactly one asset.
 */
import { expect, test } from "bun:test";

const source = await Bun.file(
	new URL("../../.github/workflows/release.yml", import.meta.url),
).text();

/** The build job's matrix block, from `matrix:` to the job's `runs-on`. */
function matrixBlock(): string {
	const start = source.indexOf("            matrix:\n");
	const end = source.indexOf("        runs-on: ${{ matrix.runner }}");
	if (start < 0 || end < 0 || end <= start) throw new Error("matrix block not found");
	return source.slice(start, end);
}

/** The `- target:` / `runner:` pairs the include block names, in file order. */
function legs(): Array<{ target: string; runner: string }> {
	const found: Array<{ target: string; runner: string }> = [];
	const lines = matrixBlock().split("\n");
	for (let i = 0; i < lines.length; i += 1) {
		const target = /- target: (bun-\S+)/.exec(lines[i] ?? "");
		if (target === null) continue;
		const runner = /runner: (\S+)/.exec(lines[i + 1] ?? "");
		if (runner === null) throw new Error(`no runner beside ${target[1]}`);
		found.push({ target: target[1] ?? "", runner: runner[1] ?? "" });
	}
	return found;
}

test("six legs, each on a runner whose OS and arch match its target", () => {
	expect(legs()).toEqual([
		{ target: "bun-darwin-arm64", runner: "macos-latest" },
		{ target: "bun-darwin-x64", runner: "macos-15-intel" },
		{ target: "bun-linux-x64", runner: "ubuntu-latest" },
		{ target: "bun-linux-arm64", runner: "ubuntu-24.04-arm" },
		{ target: "bun-windows-x64", runner: "windows-latest" },
		{ target: "bun-windows-arm64", runner: "windows-11-arm" },
	]);
});

test("no release leg installs a cross compiler any more", () => {
	// A native host per leg is the AOT contract. The aarch64 cross toolchain was the x64
	// host's workaround for linux-arm64 and must not return with the matrix.
	expect(source).not.toContain("gcc-aarch64-linux-gnu");
	expect(source).not.toContain("libc6-dev-arm64-cross");
	expect(source).not.toContain("install the aarch64 cross compiler");
});

test("every leg builds its shim and binary, proves it and attaches one asset", () => {
	const build = source.slice(source.indexOf("    build:\n"));
	for (const step of [
		"build shim ${{ matrix.target }}",
		"build ${{ matrix.target }}",
		"attach to the release",
	]) {
		expect(build).toContain(`name: ${step}`);
	}
	// Exactly one asset per leg, enforced by counting directory entries, not by globbing.
	expect(build).toContain('if [ "${#assets[@]}" -ne 1 ]');
});
