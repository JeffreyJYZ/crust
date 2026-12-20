/**
 * The release guards that are not gate steps: the install page's --version answer, the
 * changelog heading a tag needs, and the ordering that refuses before any write.
 */
import { expect, test } from "bun:test";
import { checkChangelog } from "../check-changelog.ts";
import { atOrAbove, FLOOR, hasSection, missingEntry, tagVersion } from "./changelog.ts";
import { measureInstallTag } from "./install-page.ts";

const releaseSource = await Bun.file(new URL("../release.ts", import.meta.url)).text();
const at = (needle: string): number => releaseSource.indexOf(needle);

// ---- The install-page guard is a gate too: a wrong answer stops the release ---

const fakeBunx = (answer: string, pin: string) => async (cmd: string[], cwd: string) => {
	if (cmd.includes("init"))
		await Bun.write(
			`${cwd}/my-app/package.json`,
			JSON.stringify({ dependencies: { crust: pin } }),
		);
	return answer;
};

test("a stale --version answer or a wrong scaffold pin refuses to rewrite the page", async () => {
	const spec = "github:JeffreyJYZ/crust#v0.2.25";
	await expect(measureInstallTag("v0.2.25", "0.2.25", fakeBunx("0.2.21", spec))).rejects.toThrow(
		/--version answered 0.2.21, expected 0.2.25/,
	);
	await expect(
		measureInstallTag("v0.2.25", "0.2.25", fakeBunx("0.2.25", "github:foo")),
	).rejects.toThrow(/init pinned github:foo, expected github:JeffreyJYZ/);
	const ok = await measureInstallTag("v0.2.25", "0.2.25", fakeBunx("0.2.25", spec));
	expect(ok).toEqual({ version: "0.2.25", pin: spec });
});

// ---- A version cannot be tagged without a changelog entry ------------------

test("a written entry lets the release proceed", () => {
	const text = "## [0.2.28] - 2026-11-29\n\n## [0.2.29] - 2026-11-30\n";
	expect(missingEntry(text, "0.2.29")).toBeUndefined();
});

test("a missing entry fails with the exact sentence", () => {
	expect(missingEntry("## [0.2.28] - 2026-11-29\n", "0.2.29")).toBe(
		'CHANGELOG.md has no "## [0.2.29]" section, write it before tagging',
	);
	// A shorter version's heading must not stand in for the target.
	expect(hasSection("## [0.2.2], old\n", "0.2.29")).toBe(false);
});

test("the check runs before --dry and before the gate, and refuses in both", () => {
	const computed = at("const version = nextVersion(manifest.version, level);");
	const check = at("missingEntry(changelog, version)");
	const dry = at("if (dry) {");
	const gateAt = at("await gate();");
	expect(Math.min(computed, check, dry, gateAt)).toBeGreaterThan(-1);
	expect(computed).toBeLessThan(check);
	expect(check).toBeLessThan(dry);
	expect(check).toBeLessThan(gateAt);
	// The refusal exits before the dry plan and before any write.
	expect(releaseSource.slice(check, dry)).toContain("if (missing !== undefined)");
	expect(releaseSource.slice(check, dry)).toContain("process.exit(1)");
});

// ---- CI catches a tag made without the release script ----------------------

test("only version-shaped tags at or above the floor are checked", () => {
	expect(tagVersion("v0.2.25")).toBe("0.2.25");
	expect(tagVersion("v0.2.25-rc1")).toBeUndefined();
	expect(atOrAbove("0.2.25", FLOOR)).toBe(true);
	expect(atOrAbove("0.2.24", FLOOR)).toBe(false);
	expect(atOrAbove("0.3.0", FLOOR)).toBe(true);
});

test("four documented tags pass", () => {
	const text = [25, 26, 27, 28].map((n) => `## [0.2.${n}] - 2026-11-29\n`).join("");
	const tags = [28, 27, 26, 25].map((n) => `v0.2.${n}`);
	expect(checkChangelog(text, tags, "0.2.28")).toEqual({ missing: [], count: 4 });
});

test("each missing version is named, including package.json's", () => {
	const text = "## [0.2.28] - 2026-11-29\n## [0.2.27] - 2026-11-29\n";
	const tags = ["v0.2.28", "v0.2.27", "v0.2.25", "v0.1.9"];
	expect(checkChangelog(text, tags, "0.2.29")).toEqual({
		count: 3,
		missing: [
			{ version: "## [0.2.29]", sources: ["package.json"] },
			{ version: "## [0.2.25]", sources: ["tag v0.2.25"] },
		],
	});
});
