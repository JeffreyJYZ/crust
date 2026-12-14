const { app, BrowserWindow } = require("electron");
const path = require("path");

app.on("window-all-closed", () => {
	// Stays alive on macOS by design.
	if (process.platform !== "darwin") app.quit();
});

app.on("ready", () => {
	const win = new BrowserWindow({
		webPreferences: { preload: path.join(__dirname, "preload.js") },
	});
	win.loadFile("index.html");
});
