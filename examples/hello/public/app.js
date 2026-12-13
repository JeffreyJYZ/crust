const answer = document.getElementById("answer");
const fromPlugin = document.getElementById("plugin");
const status = document.getElementById("status");

window.crust
	.invoke("greet", { name: "jyz" })
	.then((greeting) => {
		answer.textContent = greeting;
		status.textContent = "answered over the bridge · " + window.crust.baseUrl;
	})
	.catch((error) => {
		answer.textContent = "invoke failed";
		status.textContent = String(error && error.message ? error.message : error);
	});

window.crust
	.invoke("greeting", "greet", { name: "jyz" })
	.then((greeting) => {
		fromPlugin.textContent = greeting;
	})
	.catch((error) => {
		fromPlugin.textContent = "plugin invoke failed";
		status.textContent = String(error && error.message ? error.message : error);
	});