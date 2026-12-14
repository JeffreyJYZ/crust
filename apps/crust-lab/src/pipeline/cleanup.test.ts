import { describe, expect, test } from "bun:test";
import { retryCleanup } from "./cleanup";
import type { FsPort } from "../drop/materialise";

describe("retryCleanup", () => {
	test("removes dist and targets", async () => {
		const removed: string[] = [];
		const fs: FsPort = {
			mkdir: async () => {},
			write: async () => {},
			remove: async (p, rec) => { removed.push(`${p}:${rec}`); },
		};
		await retryCleanup("/w", fs);
		expect(removed).toContain("/w/app/dist:true");
	});
});