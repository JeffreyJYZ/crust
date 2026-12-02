import { describe, expect, test } from "bun:test";
import { FORMATS, hostFormat, parseFormats } from "./format";

/**
 * Formats are host-only by design: a foreign artefact only looks successful, because the payload is
 * the local platform's binary. So a format the host cannot build is asserted as a refusal, never as
 * a parsed value — these tests name the platform rather than reading `process.platform`, so they
 * prove the same thing on every runner instead of only on macOS.
 */
const HOSTS = [
	["darwin", "dmg"],
	["linux", "appimage"],
	["win32", "nsis"],
] as const;

describe("parseFormats", () => {
	test("no --format at all means dmg", () => {
		expect(parseFormats([], "darwin")).toEqual({
			ok: true,
			formats: ["dmg"],
		});
	});

	test("each host defaults to its own format", () => {
		for (const [platform, format] of HOSTS) {
			expect(hostFormat(platform)).toBe(format);
			expect(parseFormats([], platform)).toEqual({
				ok: true,
				formats: [format],
			});
		}
		expect(hostFormat("freebsd")).toBeUndefined();
	});

	test("a repeated format is built once", () => {
		// Order across formats is no longer a property: only the host's format is accepted, so the
		// surviving rule is deduplication. `--format dmg --format dmg` builds one artefact.
		expect(parseFormats(["dmg", "dmg"], "darwin")).toEqual({
			ok: true,
			formats: ["dmg"],
		});
		expect(parseFormats(["nsis"], "win32")).toEqual({
			ok: true,
			formats: ["nsis"],
		});
		expect(parseFormats(["appimage", "appimage"], "linux")).toEqual({
			ok: true,
			formats: ["appimage"],
		});
	});

	test("names every accepted format when the value is unknown", () => {
		const parsed = parseFormats(["zip"], "darwin");
		expect(parsed.ok).toBe(false);
		if (parsed.ok) throw new Error("expected a refusal");
		expect(parsed.error).toBe(`unknown format "zip" — expected ${FORMATS.join(" | ")}`);
	});

	test("every listed format parses on the host that can build it", () => {
		for (const format of FORMATS) {
			const platform = HOSTS.find(([, host]) => host === format)?.[0];
			if (platform === undefined) throw new Error(`no host named for ${format}`);
			expect(parseFormats([format], platform)).toEqual({
				ok: true,
				formats: [format],
			});
		}
	});

	test("a foreign format is a usage error naming what this host can build", () => {
		for (const [platform, host] of HOSTS) {
			for (const format of FORMATS) {
				if (format === host) continue;
				const parsed = parseFormats([format], platform);
				expect(parsed.ok).toBe(false);
				if (parsed.ok) throw new Error("expected a refusal");
				expect(parsed.error).toBe(
					`format "${format}" cannot be built on ${platform} — this host can build ${host}`,
				);
			}
		}
	});

	test("an unknown platform cannot build any format, so both routes refuse", () => {
		expect(parseFormats([], "freebsd")).toEqual({
			ok: false,
			error: "no format is known for freebsd",
		});
		expect(parseFormats(["dmg"], "freebsd")).toEqual({
			ok: false,
			error: `format "dmg" cannot be built on freebsd — no format is known for freebsd`,
		});
	});
});
