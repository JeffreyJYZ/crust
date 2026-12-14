const {
	app,
	BrowserWindow,
	ipcMain,
	dialog,
	shell,
	clipboard,
	Tray,
	Menu,
	globalShortcut,
	powerMonitor,
	autoUpdater,
	safeStorage,
	protocol,
	nativeImage,
	BrowserView,
	screen,
} = require("electron");
const path = require("path");

app.on("ready", () => {
	const win = new BrowserWindow({
		width: 900,
		height: 640,
		preload: path.join(__dirname, "preload.js"),
		webPreferences: { nodeIntegration: false, partition: "persist:fixture" },
	});
	win.loadFile("index.html");
	win.webContents.printToPDF({}).then(() => {});
	win.webContents.setZoomFactor(1.5);
	win.webContents.executeJavaScript("1 + 1");
	win.webContents.debugger.attach("1.3");
	win.webContents.send("tick", 1);
});

ipcMain.handle("greet", () => "hello");
shell.openExternal("https://example.com");
clipboard.writeText("x");
dialog.showOpenDialog({});
dialog.showSaveDialog({});
dialog.showMessageBox({});
protocol.registerFileProtocol("fixture", () => {});
nativeImage.createEmpty();
globalShortcut.register("Cmd+K", () => {});
powerMonitor.on("resume", () => {});
autoUpdater.checkForUpdates();
safeStorage.encryptString("x");
app.getPath("userData");
new Tray(nativeImage.createEmpty());
Menu.buildFromTemplate([]);
new BrowserView();
screen.getPrimaryDisplay();
require("@electron/remote");
