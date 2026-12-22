// Bind lang and dir before invoking; the set below is the RTL base languages.
const locale = navigator.language;
document.documentElement.lang = locale;
document.documentElement.dir = /^(ar|ckb|dv|fa|he|ku|ps|sd|ug|ur|yi)(?:-|$)/i.test(locale)
	? "rtl"
	: "ltr";

const answer = document.getElementById("answer");
const fromPlugin = document.getElementById("plugin");
const status = document.getElementById("status");

window.crust
	.invoke("greet", { name: "jyz" })
	.then((greeting) => {
		answer.textContent = greeting;
		answer.classList.add("ok");
		status.textContent = "answered over the bridge · " + window.crust.baseUrl;
	})
	.catch((error) => {
		answer.textContent = "invoke failed";
		answer.classList.add("bad");
		status.textContent = String(error && error.message ? error.message : error);
	});

window.crust
	.invoke("greeting", "greet", { name: "jyz" })
	.then((greeting) => {
		fromPlugin.textContent = greeting;
		fromPlugin.classList.add("ok");
	})
	.catch((error) => {
		fromPlugin.textContent = "plugin invoke failed";
		fromPlugin.classList.add("bad");
		status.textContent = String(error && error.message ? error.message : error);
	});