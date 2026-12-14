const { app, BrowserWindow } = require("electron");

app.on("ready", () => {
	const win = new BrowserWindow({});
	win.loadURL(target);
	const files = glob.sync(pattern);
	files.forEach((file) => {
		require(file);
	});
});
