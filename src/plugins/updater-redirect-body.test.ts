/**
 * A followed redirect is thrown away by `fetchFollowing`, so its body must be cancelled before any
 * follow or refusal decision. The returned final response belongs to the caller and must stay
 * readable. A cancelled or hostile hop body must never replace the policy error with its own.
 */

import { describe, expect, test } from "bun:test";

import { UpdaterAdapterError } from "@/plugins/updater-args";
import { fetchFollowing, MAX_REDIRECT_HOPS, type RedirectFetch } from "@/plugins/updater-fetch";

const RELEASE = "https://github.com/owner/app/releases/latest/download/Notes.app.zip";
const OBJECT = "https://objects.githubusercontent.com/asset/Notes.app.zip?sig=1";

function trackedRedirect(options: {
	id: string;
	cancelled: string[];
	location?: string;
	reject?: boolean;
}): Response {
	const { id, cancelled, location, reject } = options;
	const body = new ReadableStream<Uint8Array>({
		cancel() {
			cancelled.push(id);
			if (reject) return Promise.reject(new Error(`cancel-${id}-failed`));
		},
	});
	const headers = location === undefined ? undefined : { location };
	return new Response(body, { status: 302, headers });
}

async function refusedFrom(promise: Promise<Response>): Promise<UpdaterAdapterError> {
	return (await promise.catch((error: unknown) => error)) as UpdaterAdapterError;
}

describe("redirect hop bodies are cancelled, final body stays readable", () => {
	test("one https hop cancels its body and the final body is readable", async () => {
		const cancelled: string[] = [];
		const seen: string[] = [];
		const fetchImpl: RedirectFetch = async (url) => {
			seen.push(url);
			if (url === RELEASE)
				return trackedRedirect({ id: "hop1", location: OBJECT, cancelled });
			return new Response("final", { status: 200 });
		};
		const response = await fetchFollowing(RELEASE, {}, fetchImpl);
		expect(cancelled).toEqual(["hop1"]);
		expect(await response.text()).toBe("final");
		expect(seen).toEqual([RELEASE, OBJECT]);
	});

	test("a 302 to http cancels its body before refusing the plaintext hop", async () => {
		const cancelled: string[] = [];
		let requests = 0;
		const fetchImpl: RedirectFetch = async () => {
			requests += 1;
			return trackedRedirect({ id: "hop1", location: "http://plain.test/a", cancelled });
		};
		const refused = await refusedFrom(fetchFollowing(RELEASE, {}, fetchImpl));
		expect(refused).toBeInstanceOf(UpdaterAdapterError);
		expect(refused.message).toContain("only https is followed");
		expect(cancelled).toEqual(["hop1"]);
		expect(requests).toBe(1);
	});

	test("a 302 with no location cancels its body before refusing", async () => {
		const cancelled: string[] = [];
		const fetchImpl: RedirectFetch = async () => trackedRedirect({ id: "hop1", cancelled });
		const refused = await refusedFrom(fetchFollowing(RELEASE, {}, fetchImpl));
		expect(refused).toBeInstanceOf(UpdaterAdapterError);
		expect(refused.message).toContain("redirect with no location");
		expect(cancelled).toEqual(["hop1"]);
	});

	test("a 302 to an invalid url cancels its body before refusing", async () => {
		const cancelled: string[] = [];
		const fetchImpl: RedirectFetch = async () =>
			trackedRedirect({ id: "hop1", location: "http://[", cancelled });
		const refused = await refusedFrom(fetchFollowing(RELEASE, {}, fetchImpl));
		expect(refused).toBeInstanceOf(UpdaterAdapterError);
		expect(refused.message).toContain("which is not a url");
		expect(cancelled).toEqual(["hop1"]);
	});

	test("a hop-limit loop cancels every redirect body", async () => {
		const cancelled: string[] = [];
		let requests = 0;
		const fetchImpl: RedirectFetch = async () => {
			requests += 1;
			return trackedRedirect({
				id: `hop${requests}`,
				location: `https://loop.test/${requests}`,
				cancelled,
			});
		};
		const refused = await refusedFrom(fetchFollowing(RELEASE, {}, fetchImpl));
		expect(refused).toBeInstanceOf(UpdaterAdapterError);
		expect(refused.message).toContain(`more than ${MAX_REDIRECT_HOPS} redirects`);
		expect(requests).toBe(MAX_REDIRECT_HOPS + 1);
		expect(cancelled).toHaveLength(MAX_REDIRECT_HOPS + 1);
	});

	test("a plain 200 body is not cancelled and stays readable", async () => {
		const cancelled: string[] = [];
		const finalBody = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new TextEncoder().encode("final"));
				controller.close();
			},
			cancel() {
				cancelled.push("final");
			},
		});
		const fetchImpl: RedirectFetch = async () => new Response(finalBody, { status: 200 });
		const response = await fetchFollowing(RELEASE, {}, fetchImpl);
		expect(await response.text()).toBe("final");
		expect(cancelled).toEqual([]);
	});

	test("a rejected cancel does not mask the redirect refusal", async () => {
		const cancelled: string[] = [];
		const fetchImpl: RedirectFetch = async () =>
			trackedRedirect({
				id: "hop1",
				location: "http://plain.test/a",
				cancelled,
				reject: true,
			});
		const refused = await refusedFrom(fetchFollowing(RELEASE, {}, fetchImpl));
		expect(refused).toBeInstanceOf(UpdaterAdapterError);
		expect(refused.message).toContain("only https is followed");
		expect(cancelled).toEqual(["hop1"]);
	});
});
