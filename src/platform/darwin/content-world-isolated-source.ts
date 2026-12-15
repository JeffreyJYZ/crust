/**
 * The isolated-world half of the content-world bridge, as source text.
 *
 * It is a string rather than a function because it is injected as a `WKUserScript` body, and a
 * function's own source would carry its module scope into a world that has none. It talks to the
 * page world over DOM events carrying JSON *strings*, because the DOM is shared between worlds while
 * the JS object graph is not: a string is the one value that crosses safely.
 *
 * Split out of `content-world-source.ts` at the 200-line cap; that file re-exports this one, so
 * every existing import path keeps resolving.
 */

/**
 * Runs in the isolated world at document start.
 *
 * It reads the token out of `location.search`, the only place the bridge put it, keeps it in a
 * closure, and scrubs it from the shared URL before any page script runs, so page script that reads
 * `location.search` afterwards sees no credential. `history.replaceState` from this world rewrites
 * the one document both worlds navigate, which is why the page's own copy is clean too.
 *
 * The fetch is the page's existing wire call, unchanged in shape: same path, same body, same bearer
 * header. The one addition is the binary form: a `Uint8Array` argument arrives here as
 * `{ __crustInvokeBinary: base64 }`, becomes real bytes, and takes the existing binary invoke route
 * (body is the argument, plugin and command ride the query).
 */
export const CONTENT_WORLD_SOURCE = `(function () {
	var params = new URLSearchParams(location.search);
	var token = params.get("token") || "";
	if (token) {
		try {
			var clean = new URL(location.href);
			clean.searchParams.delete("token");
			history.replaceState(history.state, "", clean.pathname + clean.search + clean.hash);
		} catch (error) {}
	}
	var origin = location.origin;
	var label = (new URLSearchParams(location.search).get("window") || "").trim() || null;
	// The page client forwards a Uint8Array argument as { __crustInvokeBinary: base64 }, because
	// only a JSON string crosses worlds. It becomes real bytes here, and the existing binary
	// invoke route carries them: body is the argument, plugin and command ride the query.
	var binaryArg = function (args) {
		if (!args || typeof args !== "object" || typeof args.__crustInvokeBinary !== "string") {
			return null;
		}
		try {
			return Uint8Array.from(atob(args.__crustInvokeBinary), function (char) {
				return char.charCodeAt(0);
			});
		} catch (error) {
			return null;
		}
	};
	// The event stream needs the token too, and EventSource cannot set a header, so it is opened
	// here and its frames are relayed to the page as DOM events, the page never holds the bearer.
	var stream = null;
	var relaying = Object.create(null);
	var relay = function (name) {
		if (relaying[name] || !stream) return;
		var listener = function (message) {
			document.dispatchEvent(new CustomEvent("crust:evt", {
				detail: JSON.stringify({ event: name, data: message.data })
			}));
		};
		relaying[name] = listener;
		stream.addEventListener(name, listener);
	};
	// An unsub for a name that was never relayed, or one already released, is a no-op. The stream
	// is held only while something wants frames, so releasing the last relay closes it; a later
	// sub reopens the stream and rebinds the name.
	var unrelay = function (name) {
		var listener = relaying[name];
		if (!listener) return;
		delete relaying[name];
		if (stream) stream.removeEventListener(name, listener);
		if (stream && Object.keys(relaying).length === 0) {
			stream.close();
			stream = null;
		}
	};
	var openStream = function () {
		if (stream) return;
		try {
			stream = new EventSource(origin + "/_crust/events?token=" + encodeURIComponent(token));
		} catch (error) { return; }
		stream.onerror = function () {};
	};
	document.addEventListener("crust:sub", function (event) {
		var asked;
		try { asked = JSON.parse(event.detail); } catch (error) { return; }
		openStream();
		if (!stream || !asked) return;
		var names = Array.isArray(asked) ? asked : Object.keys(asked);
		for (var index = 0; index < names.length; index++) {
			relay(String(names[index]));
		}
	});
	document.addEventListener("crust:unsub", function (event) {
		var asked;
		try { asked = JSON.parse(event.detail); } catch (error) { return; }
		if (!asked) return;
		var names = Array.isArray(asked) ? asked : Object.keys(asked);
		for (var index = 0; index < names.length; index++) {
			unrelay(String(names[index]));
		}
	});
	document.addEventListener("crust:req", function (event) {
		var request;
		try { request = JSON.parse(event.detail); } catch (error) { return; }
		var answer = function (payload) {
			document.dispatchEvent(new CustomEvent("crust:res", { detail: JSON.stringify(payload) }));
		};
		var bytes = binaryArg(request.args);
		var send = function () {
			if (bytes) {
				var query = "?plugin=" + encodeURIComponent(request.plugin) +
					"&command=" + encodeURIComponent(request.command) +
					(label ? "&window=" + encodeURIComponent(label) : "");
				return fetch(origin + "/_crust/invoke" + query, {
					method: "POST",
					headers: {
						authorization: "Bearer " + token,
						"content-type": "application/octet-stream"
					},
					body: bytes
				});
			}
			return fetch(origin + "/_crust/invoke", {
				method: "POST",
				headers: { authorization: "Bearer " + token, "content-type": "application/json" },
				body: JSON.stringify({
					plugin: request.plugin,
					command: request.command,
					args: request.args === undefined ? null : request.args,
					window: label
				})
			});
		};		send().then(function (response) {
			return response.text().then(function (text) {
				try {
					var body = JSON.parse(text);
					if (body && body.ok === true) {
						answer({ id: request.id, ok: true, result: body.result });
					} else {
						var error = (body && body.error) || {};
						answer({
							id: request.id,
							ok: false,
							error: {
								code: typeof error.code === "string" ? error.code : "handler-error",
								message: typeof error.message === "string" ? error.message : "invoke failed",
								status: response.status,
								requires: typeof error.requires === "string" ? error.requires : undefined
							}
						});
					}
				} catch (parseError) {
					answer({
						id: request.id,
						ok: false,
						error: {
							code: "bad-response",
							message: "bridge returned non-json (" + response.status + ")",
							status: response.status
						}
					});
				}
			});
		}).catch(function () {
			answer({
				id: request.id,
				ok: false,
				error: { code: "no-fetch", message: "the bridge is unreachable", status: 0 }
			});
		});
	});
	// The page world taps its own console and uncaught errors and dispatches them as one DOM event;
	// this world owns the credential, so it is the half that can send them. A failed send is a lost
	// log line, never a page error.
	document.addEventListener("crust:log", function (event) {
		var payload = typeof event.detail === "string" ? event.detail : "";
		if (!payload) return;
		try {
			fetch(origin + "/_crust/log", {
				method: "POST",
				headers: { authorization: "Bearer " + token, "content-type": "application/json" },
				body: payload
			}).catch(function () {});
		} catch (error) {}
	});
})();`;
