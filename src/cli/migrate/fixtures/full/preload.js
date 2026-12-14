const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("api", {
	greet: () => ipcRenderer.invoke("greet"),
	sync: () => ipcRenderer.sendSync("sync"),
	listen: (cb) => ipcRenderer.on("push", cb),
});
