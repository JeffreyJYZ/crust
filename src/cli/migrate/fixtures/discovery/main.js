const path = require("path");
const glob = require("glob");
const { app, BrowserWindow } = require("electron");

app.on("ready", () => {
	const win = new BrowserWindow({});
	win.loadURL(path.join("file://", __dirname, "/index.html"));
	const files = glob.sync(path.join(__dirname, "sections/**/*.js"));
	files.forEach((file) => {
		require(file);
	});
});
