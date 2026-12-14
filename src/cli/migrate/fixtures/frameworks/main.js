const { app, BrowserWindow, ipcMain, webContents } = require("electron");
const { RpcServer } = require("@effect/rpc");
const protocol = require("./protocol.js");

app.on("ready", () => {
	const win = new BrowserWindow({
		preload: require("path").join(__dirname, "preload.js"),
	});
	win.loadFile("index.html");
	const layer = RpcServer.layer(protocol);
	webContents.send("tick", { at: Date.now() });
});

ipcMain.handle("literal", () => 1);
