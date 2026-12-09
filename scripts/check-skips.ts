/**
 * Fails when a JUnit XML report contains a skipped test that is not explicitly
 * allowlisted. `bun test` exits 0 for skips, so CI cannot tell a skip from a
 * pass by exit code; this script restores that signal.
 *
 * Usage: bun scripts/check-skips.ts <junit-report.xml>
 *
 * The report is deleted after it is read, because it is a throwaway produced
 * by the `test:no-skips` package script.
 */

// The only skipped test names that are sanctioned. Add a name here only when
// the skip has a documented justification (see docs/agents/check-skips.md).
// An empty allowlist means every skip fails the check.
const ALLOWLIST = new Set<string>([
	"click, type and console work in a real WKWebView, skipped: private WebKit _setWindowOcclusionDetectionEnabled: is unavailable on this macOS, so the occluded page draws no frames and no evaluate can be trusted",
	// A PE cannot be dlopened off Windows. That is the only skip this test may
	// take: a missing compiler on Windows is a broken runner and must fail.
	// Name is built verbatim in src/platform/windows/shim-loader-pe.test.ts.
	"a real DLL beside the exe loads through dlopen, skipped: not Windows, a PE cannot be dlopened here",
	// The Butter sweep's AX tree read: a run with activation turned off cannot have
	// AXWindows list its window, and the skip names exactly that reason. Built from
	// AX_NEEDS_ACTIVATION in scripts/butter-sweep-helpers.ts. Activation is on by default
	// now (the frontmost app is restored after the run), so only a CRUST_SWEEP_ACTIVATE=0
	// run skips this row. A bare skip, or any other name, stays an offender.
	"skipped: needs the app active on its Space for AXWindows to list its window; activation is off because CRUST_SWEEP_ACTIVATE=0 (unset or 1 activates by default, with the frontmost app restored after the run)",
]);

const DEFAULT_REPORT = ".junit-skips.xml";

function decodeEntities(value: string): string {
	return value
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&apos;/g, "'")
		.replace(/&amp;/g, "&")
		.replace(/&#x([0-9a-f]+);/gi, (_, hex: string) =>
			String.fromCodePoint(Number.parseInt(hex, 16)),
		)
		.replace(/&#([0-9]+);/g, (_, dec: string) =>
			String.fromCodePoint(Number.parseInt(dec, 10)),
		);
}

function nameOf(attributes: string): string | undefined {
	const match = attributes.match(/\bname=['"]([^'"]*)['"]/);
	return match ? decodeEntities(match[1] ?? "") : undefined;
}

export function skippedNames(xml: string): string[] {
	const names: string[] = [];
	// Require a non-slash before `>` so self-closing `<testcase/>` tags are
	// skipped; otherwise one would swallow the next test's closing tag.
	const testcase = /<testcase\b([^>]*[^\/>])>([\s\S]*?)<\/testcase>/g;
	let match: RegExpExecArray | null;
	while ((match = testcase.exec(xml)) !== null) {
		if (/<skipped\b/.test(match[2] ?? "")) {
			const name = nameOf(match[1] ?? "");
			if (name !== undefined) names.push(name);
		}
	}
	return names;
}

async function main(): Promise<number> {
	const file = process.argv[2] ?? DEFAULT_REPORT;
	let xml: string;
	try {
		xml = await Bun.file(file).text();
	} catch (error) {
		console.error(`check-skips: cannot read report ${file}: ${String(error)}`);
		return 1;
	}

	const offenders = skippedNames(xml).filter((name) => !ALLOWLIST.has(name));
	for (const name of offenders) console.log(`skipped test: ${name}`);

	// The report is a temporary artifact of the package script.
	try {
		const { rmSync } = await import("node:fs");
		rmSync(file, { force: true });
	} catch {
		// Leave cleanup failures alone; the verdict is what matters.
	}

	if (offenders.length > 0) {
		console.error(`check-skips: ${offenders.length} skipped test(s) not in allowlist`);
		return 1;
	}
	console.log("check-skips: no unapproved skips");
	return 0;
}

if (import.meta.main) process.exit(await main());
