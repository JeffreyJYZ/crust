import { mount } from "svelte";
import App from "./App.svelte";
import "./style.css";

// Bind lang and dir before invoking; the set below is the RTL base languages.
const locale = navigator.language;
document.documentElement.lang = locale;
document.documentElement.dir = /^(ar|ckb|dv|fa|he|ku|ps|sd|ug|ur|yi)(?:-|$)/i.test(locale)
	? "rtl"
	: "ltr";

const target = document.getElementById("app");
if (!target) throw new Error("svelte: index.html has no #app element");

mount(App, { target });
