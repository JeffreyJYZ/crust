const { app, BrowserWindow } = require("electron");
const path = require("node:path");

function createWindow() {
	const mainWindow = new BrowserWindow({ width: 800, height: 600 });

	mainWindow.loadFile("index.html");
	mainWindow.loadURL(path.join("file://", __dirname, "/index.html"));
}

function navigate(win, url) {
	win.loadURL(url);
}

app.whenReady().then(() => {
	createWindow();
});
