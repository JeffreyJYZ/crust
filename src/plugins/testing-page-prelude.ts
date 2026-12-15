/**
 * The helpers every `crust:testing` page script shares, and the wrapper that turns one body into an
 * expression `-evaluateJavaScript:completionHandler:` can run.
 *
 * Split out of `testing-script.ts` so a second script module (`testing-scroll.ts`) reuses the same
 * prelude without importing the command switch and creating a cycle. A page-side throw is caught
 * here and turned into the same typed failure the plugin answers, so a selector that never matched
 * reads as `not-found` rather than an opaque `NSError`.
 */

export const PRELUDE = `
var fail = function (code, message) { throw { crustCode: code, message: message }; };
var elementFor = function (selector) {
	var element = document.querySelector(selector);
	if (!element) fail("not-found", "no element matches " + selector);
	return element;
};
var rectOf = function (element) {
	var rect = element.getBoundingClientRect();
	return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
};
var attributesOf = function (element) {
	var attributes = {};
	for (var index = 0; index < element.attributes.length; index++) {
		var item = element.attributes[index];
		attributes[item.name] = item.value;
	}
	return attributes;
};
var visible = function (element) {
	var rect = element.getBoundingClientRect();
	if (!(rect.width > 0 && rect.height > 0)) return false;
	var style = getComputedStyle(element);
	if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse" || Number(style.opacity) === 0) return false;
	// Opacity multiplies down the chain and display:none removes the subtree: neither can be
	// re-enabled by a child. Visibility is inherited but overridable, so its computed value on
	// the element already accounts for an ancestor without hiding a child that turned it back on.
	var parent = element.parentElement;
	while (parent) {
		var ancestor = getComputedStyle(parent);
		if (ancestor.display === "none" || Number(ancestor.opacity) === 0) return false;
		parent = parent.parentElement;
	}
	return true;
};
`;

/** One snippet: the shared helpers, the body, and one catch that preserves the failure code. */
export function wrap(body: string): string {
	return `(function () {
${PRELUDE}
try {
${body}
} catch (error) {
	return JSON.stringify({
		ok: false,
		code: (error && error.crustCode) || "handler-error",
		message: String((error && error.message) || error)
	});
}
})()`;
}
