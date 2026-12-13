import { createApp } from "vue";
import App from "./App.vue";

// Bind lang and dir before invoking; the set below is the RTL base languages.
const locale = navigator.language;
document.documentElement.lang = locale;
document.documentElement.dir = /^(ar|ckb|dv|fa|he|ku|ps|sd|ug|ur|yi)(?:-|$)/i.test(locale)
	? "rtl"
	: "ltr";

document.body.style.margin = "0";
document.body.style.background = window.matchMedia("(prefers-color-scheme: light)").matches
	? "#fafafa"
	: "#0e0f11";

const target = document.getElementById("app");
if (!target) throw new Error("vue: index.html has no #app element");

createApp(App).mount(target);
