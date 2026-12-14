const { ipcMain } = require("electron");

ipcMain.handle("a", () => 1);
