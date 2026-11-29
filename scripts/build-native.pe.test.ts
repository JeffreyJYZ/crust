import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { peExportNames } from "./build-native/pe-exports.ts";
import { verifySymbols } from "./build-native/verify.ts";

/**
 * Minimal PE32+ with one section and an export directory listing exactly `names`.
 * `pe` is the 4-byte signature at 0x40, so the COFF header starts at 0x44: Machine there,
 * NumberOfSections at +2, SizeOfOptionalHeader at +16, optional header at pe+24.
 */
function fakePe(names: string[]): Buffer {
	const bytes = Buffer.alloc(0x800);
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const w16 = (at: number, value: number): void => view.setUint16(at, value, true);
	const w32 = (at: number, value: number): void => view.setUint32(at, value, true);
	w16(0, 0x5a4d);
	w32(0x3c, 0x40);
	w32(0x40, 0x00004550);
	w16(0x44, 0x8664);
	w16(0x46, 1);
	w16(0x54, 0xf0);
	const optional = 0x58;
	w16(optional, 0x20b);
	w32(optional + 112, 0x1000);
	w32(optional + 116, 40);
	const section = optional + 0xf0;
	w32(section + 8, 0x400);
	w32(section + 12, 0x1000);
	w32(section + 16, 0x400);
	w32(section + 20, 0x400);
	w32(0x400 + 20, names.length); // NumberOfFunctions
	w32(0x400 + 24, names.length); // NumberOfNames
	w32(0x400 + 32, 0x1100); // AddressOfNames
	for (const [index, name] of names.entries()) {
		w32(0x500 + index * 4, 0x1200 + index * 0x40);
		Buffer.from(`${name}\0`).copy(bytes, 0x600 + index * 0x40);
	}
	return bytes;
}

test("a PE export directory, not a silent empty DLL, decides the Windows symbol proof", async () => {
	const dir = await mkdtemp(join(tmpdir(), "crust-build-native-pe-"));
	try {
		const dll = join(dir, "crust-shim-windows-x64.dll");
		await writeFile(dll, fakePe(["shim_win32_ready", "shim_com_init"]));
		expect(peExportNames(dll)).toEqual(["shim_win32_ready", "shim_com_init"]);
		const proof = verifySymbols(dll, "windows", ["shim_win32_ready", "shim_absent_test"]);
		expect(proof.method).toBe("pe");
		expect(proof.missing).toEqual(["shim_absent_test"]);
		// The success path must also be a PE proof: no dlopen, no missing names, and the
		// caller can print `symbols <n> declared, 0 missing` from this result alone.
		const complete = verifySymbols(dll, "windows", ["shim_win32_ready", "shim_com_init"]);
		expect(complete.method).toBe("pe");
		expect(complete.missing).toEqual([]);
		const empty = join(dir, "no-exports.dll");
		await writeFile(empty, fakePe([]));
		expect(verifySymbols(empty, "windows", ["shim_win32_ready"]).missing).toEqual([
			"shim_win32_ready",
		]);
		const junk = join(dir, "junk.dll");
		await writeFile(junk, "not a PE");
		expect(() => peExportNames(junk)).toThrow("not a PE image");
		expect(() => peExportNames(join(dir, "never-linked.dll"))).toThrow("DLL was not produced");
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});
