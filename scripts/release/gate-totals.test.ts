import { expect, mock, test } from "bun:test";

const calls: string[] = [];
const steps: { label: string; detail: string }[] = [];
let failCommand: string | undefined;
let failures = 0;

mock.module("./git.ts", () => ({
	sh: async (cmd: string[]) => {
		calls.push(`sh ${cmd.join(" ")}`);
		return "";
	},
	shAll: async (cmd: string[]) => {
		calls.push(`shAll ${cmd.join(" ")}`);
		if (failCommand !== undefined && cmd.includes(failCommand))
			throw new Error(`${cmd.join(" ")} exited 1: ${failCommand} refused`);
		const transcript =
			(globalThis as { __testTranscript?: string }).__testTranscript ??
			"bun test v1.3\n\n 6 pass\n 0 fail\n 20 expect() calls\n";
		return transcript;
	},
	step: (label: string, detail: string) => {
		steps.push({ label, detail });
	},
	fail: (label: string, detail: string) => {
		failures++;
		steps.push({ label: `FAIL ${label}`, detail });
	},
	failureCount: () => failures,
}));

const { gate } = await import("./gate.ts");

function reset(): void {
	calls.length = 0;
	steps.length = 0;
	failCommand = undefined;
	failures = 0;
	delete (globalThis as { __testTranscript?: string }).__testTranscript;
}

test("a two-pass transcript reports the parallel pass's totals", async () => {
	reset();
	(globalThis as { __testTranscript?: string }).__testTranscript =
		"bun test v1.3\n\n 23 pass\n 0 fail\n\nbun test v1.3\n\n 3812 pass\n 0 fail\n";
	await gate();
	expect(steps.find(({ label }) => label === "test")?.detail).toBe("3812 passed, 0 failed");
});

test("a failing serial pass is not summarised as zero failures", async () => {
	reset();
	(globalThis as { __testTranscript?: string }).__testTranscript =
		"bun test v1.3\n\n 21 pass\n 2 fail\n\nbun test v1.3\n\n 3800 pass\n 0 fail\n";
	await gate();
	const detail = steps.find(({ label }) => label === "test")?.detail ?? "";
	expect(detail).toContain("2 failed");
	expect(detail).not.toBe("3800 passed, 0 failed");
});

test("an unparsable transcript says the totals were not read", async () => {
	reset();
	(globalThis as { __testTranscript?: string }).__testTranscript = "no totals here";
	await gate();
	expect(steps.find(({ label }) => label === "test")?.detail).toBe("ran, totals not parsed (exit 0)");
});