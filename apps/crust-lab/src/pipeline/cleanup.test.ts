import { describe, expect, test } from "bun:test";
import { retryCleanup } from "./cleanup";
import type { FsPort } from "../drop/materialise";

describe("retryCleanup", () => {
	test("removes dist and targets", async () => {
		const removed: string[] = [];
		const fs: FsPort = {
			mkdir: async () => {},
			write: async () => {},
			remove: async (p, rec) => {
				removed.push(`${p}:${rec}`);
			},
		};
		await retryCleanup("/w", fs);
		expect(removed).toContain("/w/app/dist:true");
	});
	test("a not-found removal is success, not an error", async () => {
		const attempted: string[] = [];
		const fs: FsPort = {
			mkdir: async () => {},
			write: async () => {},
			remove: async (p) => {
				attempted.push(p);
				throw Object.assign(new Error(`fs.remove: no path at ${p}`), { code: "not-found" });
			},
		};
		await expect(retryCleanup("/w", fs)).resolves.toBeUndefined();
		expect(attempted).toEqual([
			"/w/app/dist",
			"/w/app/target",
			"/w/app/src-tauri/target",
			"/w/app",
		]);
	});
	test("a normal cleanup invokes no removal on an absent path", async () => {
		const present = new Set<string>();
		const absent: string[] = [];
		const fs: FsPort = {
			mkdir: async (p) => {
				present.add(p);
			},
			write: async () => {},
			remove: async (p) => {
				if (!present.has(p)) {
					absent.push(p);
					throw Object.assign(new Error(`fs.remove: no path at ${p}`), {
						code: "not-found",
					});
				}
				present.delete(p);
			},
		};
		await expect(retryCleanup("/w", fs)).resolves.toBeUndefined();
		expect(absent).toEqual([]);
	});
	test("a removal refusal other than not-found surfaces", async () => {
		const fs: FsPort = {
			mkdir: async () => {},
			write: async () => {},
			remove: async () => {
				throw Object.assign(new Error("fs.remove: outside scope"), {
					code: "outside-scope",
				});
			},
		};
		await expect(retryCleanup("/w", fs)).rejects.toMatchObject({ code: "outside-scope" });
	});
});
