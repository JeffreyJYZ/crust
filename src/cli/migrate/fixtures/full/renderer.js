const api = window.api;

api.greet();
const legacy = require("electron");
legacy.remote.getCurrentWindow();
new Notification("hi");
api.webRequest.onBeforeSendHeaders(() => {});
api.setZoomFactor(2);
const { MessagePort } = legacy;
