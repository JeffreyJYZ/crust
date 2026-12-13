const WRAPPED_URL = "{{url_text}}";
const WINDOW_LABEL = "main";
const SURFACE_LABEL = "main";
const DEFAULT_NAME = "crust";

const bar = document.getElementById("bar");
const title = document.getElementById("title");

let headerHeight = 0;
let current = "";

async function call(plugin, command, args) {
	try {
		return await window.crust.invoke(plugin, command, args);
	} catch (error) {
		return { ok: false, message: String((error && error.message) || error) };
	}
}

function ok(answer) {
	return answer && answer.ok !== false;
}

function messageOf(answer, fallback) {
	const text = answer && answer.message;
	return typeof text === "string" && text.length > 0 ? text : fallback;
}

function insets() {
	return { top: headerHeight, right: 0, bottom: 0, left: 0 };
}

function noticeHeight() {
	const row = document.getElementById("notice");
	return row.hidden ? 0 : Math.ceil(row.getBoundingClientRect().height);
}

function measure() {
	return Math.ceil(bar.getBoundingClientRect().height) + noticeHeight();
}

function place() {
	headerHeight = measure();
	return insets();
}

async function relayout() {
	const height = measure();
	if (height === headerHeight) return;
	headerHeight = height;
	await call("browser", "update", { label: SURFACE_LABEL, insets: insets() });
}

async function label() {
	const answer = await call("app", "info");
	const name = ok(answer) && typeof answer.name === "string" ? answer.name.trim() : "";
	title.textContent = name.length > 0 ? name : DEFAULT_NAME;
}

async function open() {
	const answer = await call("browser", "open", {
		label: SURFACE_LABEL,
		url: WRAPPED_URL,
		insets: place(),
	});
	if (!ok(answer)) {
		await notice.say(messageOf(answer, "browser.open refused"));
		return;
	}
	current = WRAPPED_URL;
	await readState();
}

async function readState() {
	const answer = await call("browser", "state", { label: SURFACE_LABEL });
	if (!ok(answer)) return;
	if (typeof answer.url === "string" && answer.url.length > 0) current = answer.url;
	const name = title.textContent || DEFAULT_NAME;
	await call("window", "setTitle", { label: WINDOW_LABEL, title: answer.title || name });
}

async function reload() {
	if (current.length === 0) return;
	const answer = await call("browser", "navigate", { label: SURFACE_LABEL, url: current });
	if (!ok(answer)) await notice.say(messageOf(answer, "reload refused"));
	setTimeout(readState, 150);
}

async function go(command) {
	const answer = await call("browser", command, { label: SURFACE_LABEL });
	if (!ok(answer)) await notice.say(messageOf(answer, command + " refused"));
	else setTimeout(readState, 150);
}

async function end() {
	const answer = await call("window", "close", { label: WINDOW_LABEL });
	if (!ok(answer)) await notice.say(messageOf(answer, "close refused"));
}

async function keydown(event) {
	if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
	const key = String(event.key || "");
	const back = key === "[" || key === "ArrowLeft";
	const forward = key === "]" || key === "ArrowRight";
	if (back || forward) {
		event.preventDefault();
		await go(back ? "back" : "forward");
		return;
	}
	const chord = key.toLowerCase();
	if (chord !== "r" && chord !== "w") return;
	event.preventDefault();
	if (chord === "r") await reload();
	else await end();
}

const notice = window.crustNotice.create({
	call: call,
	ok: ok,
	messageOf: messageOf,
	relayout: relayout,
});

document.addEventListener("keydown", (event) => {
	keydown(event);
});

(async function boot() {
	await window.crust.ready;
	// Remote content can raise browser:popup with any URL; the person decides whether to open.
	window.crust.listen("browser:popup", (event) => {
		const decision = window.crustNotice.decidePopup(event);
		if (decision.show) notice.banner(decision);
	});
	await label();
	await open();
	// Re-read the title so the window title follows the page.
	setInterval(readState, 1500);
})();
