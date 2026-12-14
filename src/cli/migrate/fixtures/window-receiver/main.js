const { app, BrowserWindow } = require("electron");

const existing = BrowserWindow.getFocusedWindow();

app.on("ready", () => {
	const modal = new BrowserWindow({ width: 400, height: 320 });
	modal.loadURL("https://example.com/modal");
});

function navigate(win, url) {
	win.loadURL(url);
}

function focusExisting() {
	existing.loadURL("https://example.com/next");
}

function unknown(receiver) {
	getWindow(receiver).loadURL("https://example.com/unknown");
}
