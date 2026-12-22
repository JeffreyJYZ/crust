// Bind lang and dir before invoking; the set below is the RTL base languages.
const locale = navigator.language;
document.documentElement.lang = locale;
document.documentElement.dir = /^(ar|ckb|dv|fa|he|ku|ps|sd|ug|ur|yi)(?:-|$)/i.test(locale)
	? "rtl"
	: "ltr";

const answer = document.getElementById("answer");
const status = document.getElementById("status");

window.crust
	.invoke("greet", { name: "crust" })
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