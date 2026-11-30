/**
 * A coordinate sampled before and after a launch cannot prove the harness left the pointer alone:
 * the owner moves it constantly, and the two reads are seconds apart. What can be proven is the
 * invariant we control: no source on the launched path contains a pointer-write API. The only
 * Core Graphics call in this tree is `CGEventGetLocation`, a read.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const WRITE_APIS = [
	"CGEventPost",
	"CGWarpMouseCursorPosition",
	"CGDisplayMoveCursorToPoint",
	"IOHIDPostEvent",
	"mouse-move",
	"mouse-click",
	"agent-desktop",
	"cliclick",
	"setPosition(",
	"moveTo(",
] as const;

/** Every source that takes part in building or launching the bundle. */
const SOURCES = [
	"scripts/e2e-occlusion.ts",
	"scripts/occlusion/answers.ts",
	"scripts/occlusion/checks.ts",
	"scripts/occlusion/checks/restore.ts",
	"scripts/occlusion/constants.ts",
	"scripts/occlusion/fixture/config.ts",
	"scripts/occlusion/fixture/page.ts",
	"scripts/occlusion/proof.ts",
	"scripts/occlusion/sandbox.ts",
] as const;

/** One `file: api` line per pointer-write API found, empty when the launched path is read-only. */
export async function pointerWriteUses(root: string): Promise<string[]> {
	const found: string[] = [];
	for (const file of SOURCES) {
		const text = await readFile(join(root, file), "utf8");
		for (const api of WRITE_APIS) {
			if (text.includes(api)) found.push(`${file}: ${api}`);
		}
	}
	return found;
}

/** The text printed when the check passes: what was actually established. */
export const READ_ONLY_DETAIL =
	"CGEventGetLocation reads only; no pointer-write API in any launched-path source";
