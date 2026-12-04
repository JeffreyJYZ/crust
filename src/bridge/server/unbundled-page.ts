/**
 * The 404 page a document navigation gets when it asks for a path the offline
 * bundle never saved. A machine answer (the JSON envelope) stays the reply for
 * anything that does not ask for HTML, so a program still gets what it asked for.
 */

import { CrustError } from "../errors";
import { errorResponse } from "./http.ts";

export function unbundledPageResponse(
	pathname: string,
	accept: string | null,
	extra?: Record<string, string>,
): Response {
	const wantsHtml = (accept ?? "").toLowerCase().includes("text/html");
	if (!wantsHtml) {
		return errorResponse(new CrustError("not-found", pathname), extra);
	}
	const body = `<!doctype html><meta charset="utf-8"><title>Page not in offline copy</title>
<body style="font:14px ui-sans-serif,system-ui;padding:2rem;line-height:1.6;background:#111;color:#eee">
<h1 style="font-size:1rem;font-weight:600">This page is not in the offline copy</h1>
<p>The app was built from an offline copy, and <code>${escapeHtml(pathname)}</code> was not saved
with it.</p>
<button onclick="history.back()">Go back</button>`;
	return new Response(body, {
		status: 404,
		headers: {
			"content-type": "text/html; charset=utf-8",
			"cache-control": "no-store",
			"x-content-type-options": "nosniff",
			...(extra ?? {}),
		},
	});
}

function escapeHtml(value: string): string {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;");
}