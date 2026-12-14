const Comlink = require("comlink");
const endpoint = window.endpoint;

const api = Comlink.wrap(endpoint);
Comlink.expose(api, endpoint);
window.rpc.call("ping", {});
