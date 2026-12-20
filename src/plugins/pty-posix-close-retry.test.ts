/**
 * The retry half of the close contract, split out of `pty-posix-close.test.ts` to keep both files
 * under the 200-line cap: an incomplete attempt is retried while a clean close is memoised, and a
 * rejected attempt retries too with concurrent calls sharing one attempt.
 */
import { describe, expect, test } from "bun:test";
import { retryableClose } from "./pty-posix";

describe("retry after an incomplete POSIX close", () => {
	test("an incomplete attempt is retried, while a clean close is memoised", async () => {
		let attempts = 0;
		const close = retryableClose(async () => {
			attempts++;
			return attempts === 1 ? "incomplete" : "clean";
		});
		expect(await close()).toBe("incomplete");
		expect(await close()).toBe("clean");
		expect(await close()).toBe("clean");
		expect(attempts).toBe(2);
	});

	test("a rejected attempt is retried and concurrent calls share one attempt", async () => {
		let attempts = 0;
		const close = retryableClose(async () => {
			attempts++;
			if (attempts === 1) throw new Error("signal refused");
			return "clean";
		});
		await expect(close()).rejects.toThrow("signal refused");
		const results = await Promise.all([close(), close()]);
		expect(results).toEqual(["clean", "clean"]);
		expect(attempts).toBe(2);
	});
});
