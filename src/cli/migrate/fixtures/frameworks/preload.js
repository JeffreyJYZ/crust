const { contextBridge, ipcRenderer } = require("electron");
const { RpcClient } = require("@effect/rpc");
const protocol = require("./protocol.js");

contextBridge.exposeInMainWorld("rpc", {
	client: RpcClient(protocol),
	call: (channel, args) => ipcRenderer.invoke(channel, args),
	listen: (cb) => ipcRenderer.on("push", cb),
});
