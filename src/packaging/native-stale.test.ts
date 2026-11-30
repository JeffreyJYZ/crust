/**
 * The staleness refusal, proven on fabricated mtimes in temp dirs — no real dist/native and
 * no waiting on wall-clock time. Mirrors quarry's written-mtime staleness tests.
 */
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import {
	assertFreshDistNative,
	REBUILD_COMMAND,
	StaleNativeError,
	STALE_NATIVE_ENV,
} from "./native-stale.ts";

const OLD = new Date("2026-01-01T00:00:00Z");
const NEW = new Date("2026-02-01T00:00:00Z");

function tree() {
	const dir = mkdtempSync(join(tmpdir(), "crust-native-stale-"));
	const sources = join(dir, "sources");
	const artefact = join(dir, "dist", "native", "libcrust-shim-darwin-arm64.dylib");
	mkdirSync(dirname(artefact), { recursive: true });
	mkdirSync(sources, { recursive: true });
	return {
		dir,
		sources,
		artefact,
		source(rel: string, when: Date) {
			const path = join(sources, rel);
			mkdirSync(dirname(path), { recursive: true });
			writeFileSync(path, "// shim\n");
			utimesSync(path, when, when);
			return path;
		},
		built(when: Date) {
			writeFileSync(artefact, "a prebuilt dylib");
			utimesSync(artefact, when, when);
		},
		cleanup: () => rmSync(dir, { recursive: true, force: true }),
	};
}

describe("stale dist/native guard", () => {
	test("a newer shim source refuses with a named error naming the fix", async () => {
		const t = tree();
		try {
			const source = t.source("50_app.c", NEW);
			t.built(OLD);
			let thrown: unknown;
			try {
				await assertFreshDistNative({ artefact: t.artefact, sourceDir: t.sources });
			} catch (error) {
				thrown = error;
			}
			expect(thrown).toBeInstanceOf(StaleNativeError);
			expect((thrown as Error).name).toBe("StaleNativeError");
			const message = (thrown as Error).message;
			expect(message).toContain(t.artefact);
			expect(message).toContain(source);
			expect(message).toContain(REBUILD_COMMAND);
			expect(message).toContain(STALE_NATIVE_ENV);
		} finally {
			t.cleanup();
		}
	});

	test("a newer source nested in a subfolder is compared too", async () => {
		const t = tree();
		try {
			t.source("50_app.c", OLD);
			t.source("downloads/20_delegate.c", NEW);
			t.built(OLD);
			await expect(
				assertFreshDistNative({ artefact: t.artefact, sourceDir: t.sources }),
			).rejects.toBeInstanceOf(StaleNativeError);
		} finally {
			t.cleanup();
		}
	});

	test("an artefact newer than every source proceeds", async () => {
		const t = tree();
		try {
			t.source("50_app.c", OLD);
			t.built(NEW);
			await expect(
				assertFreshDistNative({ artefact: t.artefact, sourceDir: t.sources }),
			).resolves.toBeUndefined();
		} finally {
			t.cleanup();
		}
	});

	test("the escape hatch warns once and proceeds", async () => {
		const t = tree();
		try {
			t.source("50_app.c", NEW);
			t.built(OLD);
			const lines: string[] = [];
			await assertFreshDistNative({
				artefact: t.artefact,
				sourceDir: t.sources,
				allowStale: true,
				print: (line) => lines.push(line),
			});
			expect(lines.length).toBe(1);
			expect(lines[0]).toContain(STALE_NATIVE_ENV);
			expect(lines[0]).toContain(REBUILD_COMMAND);
		} finally {
			t.cleanup();
		}
	});

	test("no source tree means no comparison and no refusal", async () => {
		const t = tree();
		try {
			t.built(OLD);
			await expect(
				assertFreshDistNative({
					artefact: t.artefact,
					sourceDir: join(t.dir, "absent"),
				}),
			).resolves.toBeUndefined();
		} finally {
			t.cleanup();
		}
	});
});
