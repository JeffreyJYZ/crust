import { render } from "@solidjs/web";

import { App } from "./App";

// Bind lang and dir before invoking; the set below is the RTL base languages.
const locale = navigator.language;
document.documentElement.lang = locale;
document.documentElement.dir = /^(ar|ckb|dv|fa|he|ku|ps|sd|ug|ur|yi)(?:-|$)/i.test(locale)
	? "rtl"
	: "ltr";

document.body.style.margin = "0";

const container = document.getElementById("root");
if (!container) throw new Error("solid: index.html has no #root element");

// Solid 2 moved the DOM renderer out of `solid-js/web` into `@solidjs/web`.
render(() => <App />, container);
