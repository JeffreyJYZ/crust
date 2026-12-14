/**
 * `security.csp`: a custom policy replaces the whole header, so it must still admit the bridge's
 * inline bootstrap.
 *
 * A custom policy replaces the whole header. The bridge still injects its bootstrap as an inline
 * `<script>` with a per-response nonce, but it never rewrites an app's policy to admit that nonce.
 * The effective directive is resolved the way a browser resolves it: `script-src-elem` first, then
 * `script-src`, then `default-src`. A spelling that leaves that directive without `'unsafe-inline'`
 * loads a page where `window.crust` never installs and every invoke fails silently, refuse it
 * here, naming the directive that actually governs the bootstrap. A nonce, a hash or
 * `'strict-dynamic'` beside `'unsafe-inline'` is the same block: CSP3 ignores `'unsafe-inline'` once
 * the list carries one, so that mixture is refused too. `script-src-attr` is not in the chain: it
 * governs event handlers, not inline `<script>` blocks.
 */

import type { Validator } from "./validator.ts";

const CSP_REASON =
	"a custom policy cannot name the bridge's per-response nonce; without 'unsafe-inline' the " +
	"inline bootstrap is blocked, window.crust never installs and every invoke fails silently";

type ScriptDirective = "script-src-elem" | "script-src" | "default-src";

function cspExpectation(directive: ScriptDirective): string {
	const base = `a policy whose ${directive} includes 'unsafe-inline' (${CSP_REASON})`;
	if (directive === "script-src-elem") {
		return `${base}, script-src-elem governs inline <script> blocks in CSP3 and overrides script-src and default-src`;
	}
	return directive === "default-src"
		? `${base}, script-src falls back to default-src when absent; add a script-src that admits the nonce or loosen default-src`
		: base;
}

/** The refusal when the directive writes 'unsafe-inline' but a source beside it turns it off. */
function cspOverrideExpectation(directive: ScriptDirective, source: string): string {
	return (
		`a policy whose ${directive} keeps 'unsafe-inline' alone (remove ${source}: a browser ` +
		`ignores 'unsafe-inline' when the same directive names a nonce, a hash or ` +
		`'strict-dynamic', so the inline bootstrap is blocked and window.crust never installs)`
	);
}

/** The most specific inline-script directive present, independent of its order in the policy. */
function scriptDirective(csp: string): { name: ScriptDirective; value: string } | undefined {
	let elem: { name: ScriptDirective; value: string } | undefined;
	let script: { name: ScriptDirective; value: string } | undefined;
	let fallback: { name: ScriptDirective; value: string } | undefined;
	for (const directive of csp.split(";")) {
		if (/^\s*script-src-elem(?:\s|$)/i.test(directive)) {
			elem ??= { name: "script-src-elem", value: directive };
		} else if (/^\s*script-src(?:\s|$)/i.test(directive)) {
			script ??= { name: "script-src", value: directive };
		} else if (/^\s*default-src(?:\s|$)/i.test(directive)) {
			fallback ??= { name: "default-src", value: directive };
		}
	}
	return elem ?? script ?? fallback;
}

/**
 * A source expression that makes a browser ignore 'unsafe-inline' in the same directive: CSP3
 * drops 'unsafe-inline' from a script list carrying a nonce, a hash or 'strict-dynamic', so the
 * inline bootstrap is blocked even though 'unsafe-inline' is written there.
 */
const OVERRIDES_INLINE = /^'(?:nonce-[^']+|sha(?:256|384|512)-[^']+|strict-dynamic)'$/i;
const UNSAFE_INLINE = /^'unsafe-inline'$/i;

/** A directive's source expressions, without its name. */
function sources(directive: string): string[] {
	return directive.trim().split(/\s+/).slice(1);
}

/** What a directive's source list says about inline scripts, resolved as CSP3 resolves it. */
function inlineSources(directive: string): { inline: boolean; override?: string } {
	const tokens = sources(directive);
	return {
		inline: tokens.some((token) => UNSAFE_INLINE.test(token)),
		override: tokens.find((token) => OVERRIDES_INLINE.test(token)),
	};
}

export function validateCsp(v: Validator, csp: string): void {
	const directive = scriptDirective(csp);
	if (!directive) return;
	const { inline, override } = inlineSources(directive.value);
	if (inline && override !== undefined) {
		v.fail("security.csp", cspOverrideExpectation(directive.name, override), csp);
	} else if (!inline) {
		v.fail("security.csp", cspExpectation(directive.name), csp);
	}
}
