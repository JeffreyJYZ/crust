/**
 * Read the names in a PE export directory. The Windows CI command exports through a generated
 * `.def`; this is the proof that the link actually honoured it. A GNU-style
 * `-Wl,--export-all-symbols` on Windows clang is silently ignored by lld-link and links a DLL
 * with no export directory — which loads fine and exports nothing. That artefact must fail here,
 * not in a consumer.
 */
import { existsSync, readFileSync } from "node:fs";

/** A clear failure beats an out-of-bounds read or an empty list that looks like a clean DLL. */
function bad(path: string, why: string): never {
	throw new Error(`crust: cannot read PE exports from ${path}: ${why}`);
}

/** PE32 and PE32+ keep their data directories at different offsets from the optional header. */
export function peExportNames(path: string): string[] {
	if (!existsSync(path)) bad(path, "the DLL was not produced");
	const bytes = readFileSync(path);
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const u16 = (at: number): number => {
		if (at + 2 > view.byteLength) bad(path, "truncated header");
		return view.getUint16(at, true);
	};
	const u32 = (at: number): number => {
		if (at + 4 > view.byteLength) bad(path, "truncated header");
		return view.getUint32(at, true);
	};
	if (u16(0) !== 0x5a4d) bad(path, "not a PE image (missing MZ)");
	const pe = u32(0x3c);
	if (u32(pe) !== 0x00004550) bad(path, "missing PE signature");
	// `pe` points at the 4-byte PE signature, so IMAGE_FILE_HEADER starts at pe+4.
	// NumberOfSections is +2 into that header and SizeOfOptionalHeader is +16.
	const sections = u16(pe + 6);
	const optional = pe + 24;
	const optionalSize = u16(pe + 20);
	const directories = optional + (u16(optional) === 0x20b ? 112 : 96);
	const exportRva = u32(directories);
	const exportSize = u32(directories + 4);
	if (exportRva === 0 || exportSize === 0) return [];

	const table = optional + optionalSize;
	const ranges: Array<{ rva: number; span: number; raw: number }> = [];
	for (let index = 0; index < sections; index++) {
		const head = table + index * 40;
		ranges.push({
			rva: u32(head + 12),
			span: Math.max(u32(head + 8), u32(head + 16)),
			raw: u32(head + 20),
		});
	}
	const offset = (rva: number): number => {
		const section = ranges.find((item) => rva >= item.rva && rva < item.rva + item.span);
		if (section === undefined) bad(path, `RVA ${rva.toString(16)} is outside every section`);
		return section.raw + (rva - section.rva);
	};

	const directory = offset(exportRva);
	// IMAGE_EXPORT_DIRECTORY: NumberOfFunctions +20, NumberOfNames +24,
	// AddressOfNames +32. Iterate the NAME count, not the function count: an ordinal-only
	// export makes those two differ and would read past the name pointer table.
	const count = u32(directory + 24);
	const names = u32(directory + 32);
	const out: string[] = [];
	for (let index = 0; index < count; index++) {
		const name = offset(u32(offset(names) + index * 4));
		let end = name;
		while (end < view.byteLength && view.getUint8(end) !== 0) end++;
		if (end >= view.byteLength) bad(path, "unterminated export name");
		out.push(new TextDecoder().decode(bytes.subarray(name, end)));
	}
	return out;
}
